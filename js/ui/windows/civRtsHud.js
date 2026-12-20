/**
 * Civilization + RTS HUD, Command Bar, Live Unit Inspector,
 * 8-Era Industrial Tech Tree Modal, and Diplomacy & Victory Modal.
 *
 * Pure UI module (named exports only).
 */

import {
  CIV_ERAS,
  CIV_TECHS,
  CIV_RESOURCES,
  canResearchCivTech,
} from '../../config/civRtsEras.js';
import {
  CIV_BUILDINGS,
  CIV_UNIT_TYPES,
} from '../../config/civUnits.js';
import {
  getDayHour,
  getDayPhase,
  formatClockTime,
} from '../../simulation/dayCycle.js';
import { playCivSfx } from '../../audio/civSfx.js';
import { openCivModelViewer, closeCivModelViewer, isCivModelViewerOpen } from './civModelViewer.js';
import { createCivMinimap } from './civMinimap.js';
import { hudIcon } from '../hudIcons.js';
import { getTreeGrove } from '../../simulation/civTrees.js';
import { vectorKindForTypeId, getVectorUnitSprite, glbUnitTypeMapped, getGlbTypeUnitSprite } from '../../renderer/civVectorUnits.js';
import { onGlbAssetLoaded } from '../../renderer/glbUnits.js';
import { drawCivUnitModel } from '../../renderer/civUnitModels.js';
import { computeUnitPose } from '../../renderer/civAnim.js';

const PLAYER_FACTION_ID = 1;

const FACTION_BADGE_META = Object.freeze({
  1: { name: 'Blue', badge: '🔵', color: '#2563eb' },
  2: { name: 'Red', badge: '🔴', color: '#dc2626' },
  3: { name: 'Green', badge: '🟢', color: '#16a34a' },
  4: { name: 'Amber', badge: '🟡', color: '#d97706' },
});

function getFactionBadgeMeta(factionId, explicitColor = null) {
  const fid = Number(factionId) || 1;
  const base = FACTION_BADGE_META[fid] || { name: `Faction ${fid}`, badge: '🏳️', color: '#64748b' };
  return {
    name: base.name,
    badge: base.badge,
    color: explicitColor || base.color,
  };
}

const SKIRMISH_PRESETS = Object.freeze([
  {
    id: 'continental_divide',
    name: 'Continental Divide',
    tag: '🏔️ Land & Choke',
    desc: 'Twin landmasses separated by a contested central valley and resource-rich borderlands.',
    factions: [1, 2],
  },
  {
    id: 'archipelago_straits',
    name: 'Archipelago Straits',
    tag: '🌊 Naval & Air',
    desc: 'Island chains and deep-water channels built for warships, amphibious landings, and carriers.',
    factions: [1, 2],
  },
  {
    id: 'highland_crossroads',
    name: 'Highland Crossroads',
    tag: '🛤️ Transit & Siege',
    desc: 'Elevated plateaus linked by natural passes ideal for spline roads, railways, and artillery.',
    factions: [1, 2],
  },
  {
    id: 'mass_war_arena',
    name: 'Mass War Arena',
    tag: '⚔️ 500v500 Pitched',
    desc: 'Wide open battleground primed for massive multi-era combined-arms clashes.',
    factions: [1, 2],
  },
  {
    id: 'two_v_two_alliance',
    name: '2v2 Grand Alliance',
    tag: '🤝 2v2 Teams',
    desc: 'Blue & Green allied kingdoms clash against Red & Amber across fortified valleys and trade roads.',
    factions: [1, 3, 2, 4],
    teamsLabel: '🔵 Blue + 🟢 Green vs 🔴 Red + 🟡 Amber',
  },
  {
    id: 'four_kingdoms_ffa',
    name: 'Four Kingdoms FFA',
    tag: '👑 4-Way FFA',
    desc: 'Four rival empires (Blue, Red, Green, Amber) battle for territory, Wonders, and central gold.',
    factions: [1, 2, 3, 4],
    teamsLabel: '🔵 Blue · 🔴 Red · 🟢 Green · 🟡 Amber',
  },
]);

const WAR_UNIT_CLASSES = Object.freeze([
  { id: 'infantry', label: 'Infantry' },
  { id: 'ranged', label: 'Ranged' },
  { id: 'firearms', label: 'Firearms' },
  { id: 'mounted', label: 'Mounted' },
  { id: 'siege', label: 'Siege' },
  { id: 'air', label: 'Air' },
  { id: 'naval', label: 'Naval' },
]);

let warStatsModPromise = null;
let warStatsMod = null;
function ensureWarStatsModule(onReady) {
  if (warStatsMod) return;
  if (!warStatsModPromise) {
    warStatsModPromise = import('../../simulation/civWarStats.js')
      .then((m) => {
        warStatsMod = m;
        if (typeof onReady === 'function') onReady();
        return m;
      })
      .catch(() => null);
  }
}

function readWarStatsFallback(state) {
  const raw = state?.civWarStats;
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const byId = raw?.factions || raw?.byFaction || raw || {};
  const list = [];
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f) continue;
    const rec = byId[f.id] || byId[String(f.id)] || {};
    list.push({
      factionId: f.id,
      name: f.name || (f.id === PLAYER_FACTION_ID ? 'Player' : `Faction #${f.id}`),
      color: getFactionBadgeMeta(f.id, f.color).color,
      kills: Number(rec.kills) || 0,
      deaths: Number(rec.deaths) || 0,
      damageDealt: Number(rec.damageDealt) || 0,
      healingDone: Number(rec.healingDone) || 0,
      attritionBlocked: Number(rec.attritionBlocked) || 0,
      buildingsCaptured: Number(rec.buildingsCaptured) || 0,
      killsByClass: rec.killsByClass && typeof rec.killsByClass === 'object' ? rec.killsByClass : {},
    });
  }
  return { factions: list };
}

let civVictoryModPromise = null;
let civVictoryMod = null;
function ensureCivVictoryModule(onReady) {
  if (civVictoryMod) return;
  if (!civVictoryModPromise) {
    civVictoryModPromise = import('../../simulation/civVictory.js')
      .then((m) => {
        civVictoryMod = m;
        if (typeof onReady === 'function') onReady();
        return m;
      })
      .catch(() => null);
  }
}

function formatVictoryDuration(ticks, durationSeconds) {
  const secs = Number.isFinite(durationSeconds)
    ? Math.max(0, Math.round(durationSeconds))
    : Math.max(0, Math.round((Number(ticks) || 0) / 20));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

function readObjectivesSnapshot(state) {
  if (civVictoryMod && typeof civVictoryMod.getCivScenarioObjectives === 'function') {
    try {
      const res = civVictoryMod.getCivScenarioObjectives(state);
      if (Array.isArray(res)) return { objectives: res };
      if (res && Array.isArray(res.objectives)) return res;
    } catch (_) {
      // fall back below
    }
  }
  const evalData = civVictoryMod && typeof civVictoryMod.evaluateCivVictory === 'function'
    ? civVictoryMod.evaluateCivVictory(state)
    : null;
  const presetId = state?.skirmishPresetId || state?.settings?.skirmishPresetId || null;
  const custom = Array.isArray(state?.civObjectives) ? state.civObjectives : null;
  if (custom && custom.length > 0) {
    return { presetId, objectives: custom };
  }
  const singPct = Math.round(Number(evalData?.singularityPct) || 0);
  const conqPct = Math.round(Number(evalData?.conquestPct) || 0);
  const terrPct = Math.round(Number(evalData?.territoryPct) || 0);
  const econPct = Math.round(Number(evalData?.economicPct) || 0);
  const wondPts = Number(evalData?.wonderPoints) || 0;
  const wondTarget = Number(evalData?.wonderTarget) || 8;
  const wondPct = Math.round(Number(evalData?.wonderPct) || Math.min(100, (wondPts / Math.max(1, wondTarget)) * 100));
  return {
    presetId,
    objectives: [
      { id: 'conquest', title: 'Conquest Victory', description: 'Eliminate all rival Civic Centers and military units', pct: conqPct, done: conqPct >= 100 },
      { id: 'wonder', title: 'Wonder Victory', description: `Accumulate ${wondTarget} Wonder Points`, progress: wondPts, target: wondTarget, pct: wondPct, done: wondPct >= 100 },
      { id: 'territory', title: 'Territory Victory', description: 'Control 65% of claimable territory', pct: terrPct, done: terrPct >= 100 },
      { id: 'economic', title: 'Economic Hegemony', description: 'Reach 5,000 Gold & 50 Deliveries (or 3,000 Science in Era 7)', pct: econPct, done: econPct >= 100 },
      { id: 'singularity', title: 'Singularity Victory', description: 'Reach Singularity Age & complete Singularity Core', pct: singPct, done: singPct >= 100 },
    ],
  };
}

function readVictorySummarySnapshot(state) {
  if (civVictoryMod && typeof civVictoryMod.getCivVictorySummary === 'function') {
    try {
      const res = civVictoryMod.getCivVictorySummary(state);
      if (res && typeof res === 'object') return res;
    } catch (_) {
      // fall back below
    }
  }
  const v = state?.civVictory || null;
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const war = warStatsMod && typeof warStatsMod.getWarStatsSnapshot === 'function'
    ? warStatsMod.getWarStatsSnapshot(state)
    : readWarStatsFallback(state);
  const warFactions = Array.isArray(war?.factions) ? war.factions : [];
  const winnerFaction = v
    ? factions.find((f) => f && f.id === v.winnerFactionId) || null
    : null;
  const ticks = Number(v?.tick ?? state?.tick) || 0;
  return {
    over: Boolean(v),
    winnerFactionId: v?.winnerFactionId ?? null,
    winnerName: winnerFaction?.name || (v?.winnerFactionId === PLAYER_FACTION_ID ? 'Player' : v?.winnerFactionId != null ? `Faction #${v.winnerFactionId}` : null),
    winnerColor: winnerFaction?.color || '#fde047',
    victoryType: v?.victoryType || null,
    summary: v?.summary || '',
    tick: ticks,
    durationText: formatVictoryDuration(ticks),
    factions: warFactions.map((f) => {
      const kills = Number(f.kills) || 0;
      const deaths = Number(f.deaths) || 0;
      return {
        factionId: f.factionId,
        name: f.name,
        color: f.color,
        kills,
        deaths,
        kd: deaths > 0 ? (kills / deaths).toFixed(2) : kills > 0 ? `${kills}.00` : '0.00',
        damageDealt: Number(f.damageDealt) || 0,
        healingDone: Number(f.healingDone) || 0,
        interceptions: Number(f.interceptions ?? f.attritionBlocked) || 0,
        captures: Number(f.captures ?? f.buildingsCaptured) || 0,
      };
    }),
  };
}

const BUILDING_BY_ID = Object.fromEntries(CIV_BUILDINGS.map((b) => [b.id, b]));
const UNIT_BY_ID = Object.fromEntries(CIV_UNIT_TYPES.map((u) => [u.id, u]));
const TECH_BY_ID = Object.fromEntries(CIV_TECHS.map((t) => [t.id, t]));
const ERA_BY_ID = Object.fromEntries(CIV_ERAS.map((e) => [e.id, e]));
const RES_ICON_BY_ID = Object.fromEntries(CIV_RESOURCES.map((r) => [r.id, r.icon]));

/** Extra Naval, Air, and Singularity building/unit fallbacks for forward-compatibility. */
const EXTRA_TRAIN_UNITS_BY_BUILDING = Object.freeze({
  shipyard: ['galley', 'frigate', 'battleship'],
  military_airfield: ['fighter_jet', 'stealth_bomber'],
});

const EXTRA_BUILDING_IDS = new Set(['shipyard', 'military_airfield', 'singularity_core_site']);
const EXTRA_UNIT_IDS = new Set(['galley', 'frigate', 'battleship', 'fighter_jet', 'stealth_bomber']);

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

function isUnitDefMounted(uDef) {
  if (!uDef) return false;
  if (typeof uDef.mounted === 'boolean') return uDef.mounted;
  if (MOUNTED_UNIT_IDS.has(uDef.id)) return true;
  if (uDef.animProfile === 'mounted' || uDef.animProfile === 'chariot') return true;
  if (uDef.role === 'cavalry') return true;
  return false;
}

function isUnitDefFirearms(uDef) {
  if (!uDef) return false;
  if (FIREARMS_UNIT_IDS.has(uDef.id)) return true;
  const cls = String(uDef.unitClass || '').toLowerCase();
  if (cls.includes('firearm') || cls.includes('sniper') || cls.includes('gun')) return true;
  if (uDef.projectileType === 'bullet' && uDef.role !== 'armor' && !uDef.isNaval && !uDef.isAir) return true;
  return false;
}

/** Precomputed map: techId -> array of unlocked unit/building defs. */
const UNITS_BY_TECH_REQ = new Map();
for (let i = 0; i < CIV_UNIT_TYPES.length; i++) {
  const u = CIV_UNIT_TYPES[i];
  if (!u.techReq) continue;
  let arr = UNITS_BY_TECH_REQ.get(u.techReq);
  if (!arr) {
    arr = [];
    UNITS_BY_TECH_REQ.set(u.techReq, arr);
  }
  arr.push(u);
}

const BUILDINGS_BY_TECH_REQ = new Map();
for (let i = 0; i < CIV_BUILDINGS.length; i++) {
  const b = CIV_BUILDINGS[i];
  if (!b.techReq) continue;
  let arr = BUILDINGS_BY_TECH_REQ.get(b.techReq);
  if (!arr) {
    arr = [];
    BUILDINGS_BY_TECH_REQ.set(b.techReq, arr);
  }
  arr.push(b);
}

const FORMATION_OPTIONS = Object.freeze([
  { id: 'line', label: 'Line' },
  { id: 'wedge', label: 'Wedge' },
  { id: 'box', label: 'Box' },
  { id: 'scattered', label: 'Scattered' },
]);

const STANCE_OPTIONS = Object.freeze([
  { id: 'aggressive', label: 'Aggressive' },
  { id: 'defensive', label: 'Defensive' },
  { id: 'stand_ground', label: 'Stand Ground' },
]);

const PHASE_ICON = Object.freeze({
  dawn: '🌅',
  day: '☀️',
  dusk: '🌇',
  night: '🌙',
});

const PHASE_LABEL = Object.freeze({
  dawn: 'Dawn',
  day: 'Day',
  dusk: 'Dusk',
  night: 'Night',
});

function capitalize(str) {
  if (typeof str !== 'string' || !str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/** Format a resource cost object compactly, e.g. "🪵60 🪨25". */
function formatCostCompact(cost) {
  if (!cost || typeof cost !== 'object') return 'Free';
  const parts = [];
  for (const [resId, amt] of Object.entries(cost)) {
    const n = Number(amt);
    if (!Number.isFinite(n) || n <= 0) continue;
    const ic = RES_ICON_BY_ID[resId] || resId;
    parts.push(`${ic}${Math.round(n)}`);
  }
  return parts.length ? parts.join(' ') : 'Free';
}

const RES_LABEL_BY_ID = Object.freeze(
  Object.fromEntries(CIV_RESOURCES.map((r) => [r.id, r.name]))
);

/** Render illustrated SVG cost chips (highlighting any resource below stockpile). */
function appendCostChips(parent, cost, stockpile = null) {
  if (!parent) return;
  const entries = cost && typeof cost === 'object'
    ? Object.entries(cost).filter(([, amt]) => Number.isFinite(Number(amt)) && Number(amt) > 0)
    : [];
  if (entries.length === 0) {
    const freeEl = document.createElement('span');
    freeEl.className = 'civ-cost-chip is-free';
    freeEl.textContent = 'Free';
    parent.appendChild(freeEl);
    return;
  }
  for (let i = 0; i < entries.length; i++) {
    const [resId, rawAmt] = entries[i];
    const req = Math.round(Number(rawAmt));
    const have = stockpile && typeof stockpile === 'object' ? (Number(stockpile[resId]) || 0) : Infinity;
    const isShort = Number.isFinite(have) && have < req;
    const chip = document.createElement('span');
    chip.className = isShort ? 'civ-cost-chip is-short' : 'civ-cost-chip';
    const resName = RES_LABEL_BY_ID[resId] || capitalize(resId);
    chip.title = isShort ? `${resName}: need ${req} (have ${Math.floor(have)})` : `${resName}: ${req}`;
    try {
      const icon = hudIcon(resId);
      icon.classList.add('civ-cost-svg');
      chip.appendChild(icon);
    } catch (_) {
      const fallback = document.createElement('span');
      fallback.textContent = RES_ICON_BY_ID[resId] || resId;
      chip.appendChild(fallback);
    }
    const val = document.createElement('span');
    val.className = 'civ-cost-num';
    val.textContent = String(req);
    chip.appendChild(val);
    parent.appendChild(chip);
  }
}

const PAINTED_BUILDING_ICON_PATHS = Object.freeze({
  civic_center: { 0: 'assets/painted/stone/civic_center.svg', 1: 'assets/painted/bronze/civic_center.svg', 3: 'assets/painted/medieval/civic_center.svg' },
  mud_hut: { 0: 'assets/painted/stone/mud_hut.svg' },
  granary: { 0: 'assets/painted/stone/granary.svg', 3: 'assets/painted/medieval/granary.svg' },
  lumber_camp: { 0: 'assets/painted/stone/lumber_camp.svg' },
  barracks: { 0: 'assets/painted/stone/barracks.svg', 1: 'assets/painted/bronze/barracks.svg', 3: 'assets/painted/medieval/barracks.svg' },
  storage_pit: { 0: 'assets/painted/stone/storage_pit.svg', 3: 'assets/painted/medieval/storage_pit.svg' },
  palisade_wall: { 0: 'assets/painted/stone/palisade_wall.svg' },
  palisade_gate: { 0: 'assets/painted/stone/palisade_gate.svg' },
  watch_tower: { 0: 'assets/painted/stone/watch_tower.svg', 1: 'assets/painted/bronze/watch_tower.svg', 3: 'assets/painted/medieval/watch_tower.svg' },
  watchtower: { 0: 'assets/painted/stone/watch_tower.svg', 1: 'assets/painted/bronze/watch_tower.svg', 3: 'assets/painted/medieval/watch_tower.svg' },
  scaffold_tower: { 0: 'assets/painted/stone/scaffold_tower.svg' },
  adobe_house: { 1: 'assets/painted/bronze/adobe_house.svg' },
  granary_silo: { 1: 'assets/painted/bronze/granary_silo.svg' },
  storage_depot: { 1: 'assets/painted/bronze/storage_depot.svg', 3: 'assets/painted/medieval/storage_depot.svg' },
  bronze_smithy: { 1: 'assets/painted/bronze/bronze_smithy.svg' },
  pottery_kiln: { 1: 'assets/painted/bronze/pottery_kiln.svg' },
  irrigation_sluice: { 1: 'assets/painted/bronze/irrigation_sluice.svg' },
  mudbrick_wall: { 1: 'assets/painted/bronze/mudbrick_wall.svg' },
  wall_gate: { 1: 'assets/painted/bronze/wall_gate.svg' },
  chariot_yard: { 1: 'assets/painted/bronze/chariot_yard.svg' },
  chariot_stable: { 1: 'assets/painted/bronze/chariot_yard.svg' },
  river_port: { 1: 'assets/painted/bronze/river_port.svg' },
  manor_house: { 3: 'assets/painted/medieval/manor_house.svg' },
  watermill: { 3: 'assets/painted/medieval/watermill.svg' },
  blacksmith: { 3: 'assets/painted/medieval/blacksmith.svg' },
  market: { 3: 'assets/painted/medieval/market.svg' },
  stone_wall: { 3: 'assets/painted/medieval/stone_wall.svg' },
  gatehouse: { 3: 'assets/painted/medieval/gatehouse.svg' },
  siege_workshop: { 3: 'assets/painted/medieval/siege_workshop.svg' },
  shipyard: { 3: 'assets/painted/medieval/shipyard.svg' },
  dock: { 3: 'assets/painted/medieval/dock.svg' },
  castle: { 3: 'assets/painted/medieval/castle.svg' },
  monastery: { 3: 'assets/painted/medieval/monastery.svg' },
  gunsmith_armory: { 3: 'assets/painted/medieval/gunsmith_armory.svg' },
});

function resolveBuildingPaintedPath(typeId, eraIndex = 0) {
  const rec = PAINTED_BUILDING_ICON_PATHS[typeId];
  if (!rec) return null;
  const e = Number(eraIndex) || 0;
  if (e <= 3) {
    const keys = Object.keys(rec).map(Number).sort((a, b) => a - b);
    let chosen = null;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] <= e) chosen = rec[keys[i]];
    }
    if (!chosen && keys.length > 0) chosen = rec[keys[0]];
    return chosen;
  }
  return null;
}

function buildingHudIconKey(bDef, typeId) {
  const id = String(typeId || bDef?.id || '');
  if (id === 'castle') return 'castle';
  if (id === 'market') return 'market';
  if (id === 'dock' || id === 'river_port') return 'dock';
  if (id === 'shipyard') return 'ship';
  if (id.includes('wall')) return 'wall';
  if (id.includes('gate')) return 'gate';
  if (id.includes('tower') || id === 'air_defense_turret' || id === 'missile_silo') return 'tower';
  if (id === 'lumber_camp') return 'wood';
  if (id === 'granary' || id === 'granary_silo' || id === 'watermill' || id === 'irrigation_sluice') return 'food';
  if (id === 'quarry_camp') return 'stone';
  if (id === 'storage_pit' || id === 'storage_depot') return 'depot';
  if (id === 'drone_hangar' || id === 'military_airfield') return 'plane';
  if (bDef?.category === 'housing') return 'housing';
  if (bDef?.category === 'science' || bDef?.isWonder || bDef?.category === 'wonder') return 'science';
  if (bDef?.category === 'military' || bDef?.category === 'defense') return 'military';
  if (bDef?.category === 'economy') return 'industry';
  return 'city';
}

function appendIllustratedBuildingIcon(parent, typeId, bDef, eraIndex = 0) {
  if (!parent) return;
  const painted = resolveBuildingPaintedPath(typeId, eraIndex);
  if (painted) {
    const img = document.createElement('img');
    img.src = painted;
    img.alt = bDef?.name || String(typeId || '');
    img.className = 'campaign-painted-thumb';
    parent.appendChild(img);
    return;
  }
  try {
    const icon = hudIcon(buildingHudIconKey(bDef, typeId));
    icon.classList.add('campaign-hud-thumb-svg');
    parent.appendChild(icon);
  } catch (_) {
    parent.textContent = (bDef?.name || String(typeId || '?')).charAt(0).toUpperCase();
  }
}

const unitPortraitCache = new Map();
onGlbAssetLoaded(() => unitPortraitCache.clear());

function cropAndCenterCanvasToDataUrl(srcCanvas, outSize = 48, pad = 3) {
  if (!srcCanvas || typeof document === 'undefined') return null;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (!(w > 0 && h > 0)) return null;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  const imgData = sctx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (imgData[row + x * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d');
  if (!octx) return null;
  const avail = Math.max(8, outSize - pad * 2);
  const scale = Math.min(avail / bw, avail / bh);
  const dw = bw * scale;
  const dh = bh * scale;
  const dx = (outSize - dw) * 0.5;
  const dy = (outSize - dh) * 0.5;
  octx.imageSmoothingEnabled = true;
  octx.drawImage(srcCanvas, minX, minY, bw, bh, dx, dy, dw, dh);
  return out.toDataURL();
}

function getUnitPortraitSrc(typeId, eraIndex = 0, teamColor = '#2563eb') {
  const tid = String(typeId || 'villager');
  const era = Number(eraIndex) || 0;
  if ((tid === 'villager' || tid === 'citizen') && era <= 0) {
    return 'assets/painted/stone/villager.svg';
  }
  const color = typeof teamColor === 'string' && teamColor ? teamColor : '#2563eb';
  const cacheKey = `${tid}|${era}|${color}`;
  if (unitPortraitCache.has(cacheKey)) {
    return unitPortraitCache.get(cacheKey);
  }
  let dataUrl = null;
  if (typeof document !== 'undefined') {
    try {
      const vKind = vectorKindForTypeId(tid);
      if (vKind) {
        // A4b: era is the real era index here (glb index entries are era-specific); vector bucket derived inside
        const sprite = getVectorUnitSprite(vKind, 3, 'idle', 0, color, null, era, 0, undefined, tid, era);
        if (sprite?.canvas) {
          dataUrl = cropAndCenterCanvasToDataUrl(sprite.canvas, 48, 3);
        }
      }
      if (!dataUrl && glbUnitTypeMapped({ typeId: tid, id: 0, eraIndex: era })) {
        const sprite = getGlbTypeUnitSprite({ typeId: tid, id: 0, eraIndex: era }, { srcDir: 'S', pose: 'idle', frame: 0, dir8: 4 }, color, era, 1);
        if (sprite?.canvas) dataUrl = cropAndCenterCanvasToDataUrl(sprite.canvas, 48, 3);
      }
      if (!dataUrl) {
        const scratch = document.createElement('canvas');
        scratch.width = 96;
        scratch.height = 96;
        const ctx = scratch.getContext('2d');
        if (ctx) {
          const def = UNIT_BY_ID[tid];
          const mockUnit = {
            id: 0,
            typeId: tid,
            role: def?.role || 'infantry',
            unitClass: def?.unitClass || 'infantry',
            animProfile: def?.animProfile,
            eraIndex: era,
            action: 'idle',
            dir: Math.PI * 0.25,
            hp: def?.hp || 100,
            maxHp: def?.hp || 100,
          };
          let animPose = null;
          try { animPose = computeUnitPose(mockUnit, 0); } catch (_) { animPose = null; }
          drawCivUnitModel(ctx, mockUnit, {
            x: 48,
            y: 74,
            scale: 1.65,
            eraIndex: era,
            nightAlpha: 0,
            timeSec: 0,
            animPose,
            teamColor: color,
          });
          dataUrl = cropAndCenterCanvasToDataUrl(scratch, 48, 3);
        }
      }
    } catch (_) {
      dataUrl = null;
    }
  }
  unitPortraitCache.set(cacheKey, dataUrl);
  return dataUrl;
}

function appendIllustratedUnitIcon(parent, typeId, defName, eraIndex = 0, teamColor = '#2563eb') {
  if (!parent) return;
  const src = getUnitPortraitSrc(typeId, eraIndex, teamColor);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = defName || String(typeId || '');
    img.className = 'campaign-unit-portrait-img';
    parent.appendChild(img);
    return;
  }
  const uDef = UNIT_BY_ID[typeId];
  const fallbackKey = (typeId === 'villager' || uDef?.role === 'civilian')
    ? 'population'
    : (uDef?.isNaval || uDef?.unitClass === 'naval')
      ? 'ship'
      : (uDef?.isAir || uDef?.unitClass === 'air')
        ? 'plane'
        : 'military';
  try {
    const icon = hudIcon(fallbackKey);
    icon.classList.add('campaign-hud-thumb-svg');
    parent.appendChild(icon);
  } catch (_) {
    parent.textContent = (defName || String(typeId || '?')).charAt(0).toUpperCase();
  }
}

/** Campaign build-menu categories (bottom-right panel tabs), in display order. */
const CAMPAIGN_BUILD_TABS = Object.freeze([
  Object.freeze({ id: 'shelters', label: 'Shelters' }),
  Object.freeze({ id: 'workshops', label: 'Workshops' }),
  Object.freeze({ id: 'forage', label: 'Forage & Hunt' }),
  Object.freeze({ id: 'defense', label: 'Defense' }),
  Object.freeze({ id: 'ceremony', label: 'Ceremony' }),
]);

/**
 * Map a building definition onto a campaign build-menu tab by its
 * category/role: housing -> Shelters, gathering/storage camps (economy
 * dropoffs) -> Forage & Hunt, military/defense -> Defense,
 * wonders/temples/monuments -> Ceremony, everything else (civic,
 * science and other production buildings) -> Workshops.
 */
function campaignBuildCategoryFor(b) {
  if (!b) return 'workshops';
  const id = String(b.id || '');
  if (b.isWonder || b.category === 'wonder' || id.startsWith('wonder_') || b.triggersVictory) return 'ceremony';
  if (/(temple|monaster|shrine|altar|ceremon)/.test(id)) return 'ceremony';
  if (id === 'storage_pit') return 'shelters';
  // Bronze Age parity tiles: smithy/kiln are workshops (not forage camps),
  // the irrigation sluice is an economy drop-off like the granary/depot.
  if (id === 'bronze_smithy' || id === 'pottery_kiln') return 'workshops';
  if (id === 'irrigation_sluice') return 'forage';
  // Medieval Age parity tiles: the blacksmith is a workshop (not a forage
  // camp); the watermill is a food-processing drop-off like the irrigation
  // sluice. Manor House (housing), Stone Wall/Gatehouse/Watch Tower/
  // Barracks/Siege Workshop/Dock (defense/military), Granary/Storage Depot
  // (economy drop-offs) and Market (workshops) already map via category.
  if (id === 'blacksmith') return 'workshops';
  if (id === 'watermill') return 'forage';
  if (id === 'dock') return 'defense';
  if (b.category === 'housing') return 'shelters';
  if (b.category === 'defense' || b.category === 'military') return 'defense';
  if (b.category === 'economy' && id !== 'market') return 'forage';
  return 'workshops';
}

/** Small inline SVG silhouette per campaign build category (stroke = currentColor). */
function campaignBuildingIconSvg(category) {
  const paths = {
    shelters: '<path d="M3 17 18 6l15 11"/><path d="M7 15v10h22V15"/><path d="M15 25v-6a3 3 0 0 1 6 0v6"/>',
    workshops: '<path d="M5 26V12l9-6 9 6v14"/><path d="M23 26V7h6v19"/><path d="M9 26v-6h6v6"/>',
    forage: '<path d="M18 3l6 9h-3l4 6H11l4-6h-3z"/><path d="M18 18v7M12 25h12"/><circle cx="7.5" cy="22.5" r="2.6"/><circle cx="28.5" cy="22.5" r="2.6"/>',
    defense: '<path d="M10 27V9h3.5v3h4V9H21v3h5v15"/><path d="M18 9V4M18 4h6l-2 2.5L24 9h-6"/><path d="M15 27v-6a3 3 0 0 1 6 0v6"/>',
    ceremony: '<path d="M4 10 18 4l14 6"/><path d="M6 13.5h24M8 13.5V23M15 13.5V23M21 13.5V23M28 13.5V23M5 26.5h26M5 23h26"/>',
  };
  return `<svg viewBox="0 0 36 30" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[category] || paths.workshops}</svg>`;
}

/** Small inline SVG icons for the campaign selection command buttons. */
function campaignCommandIconSvg(kind) {
  const paths = {
    move: '<path d="M4 20 19 5"/><path d="M11 5h8v8"/><circle cx="4" cy="20" r="1.6"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    attack: '<path d="M4 4l10 10M20 4L10 14"/><path d="M13.5 4.5l5-1 1 5M4.5 13.5l-1 5 5 1"/><circle cx="9" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/>',
    hunt: '<path d="M7 5 5 2M10 5l0-3M13 5l2-3"/><path d="M10 9c-3 2-5 5-5 8l6 3 6-3c0-3-2-6-5-8z"/><path d="M6 22l1-5M14 22l1-5"/><path d="M10 9v-4"/>',
    gather: '<path d="M5 11h14l-2 9H7z"/><path d="M8 11c0-3 2-5 4-5s4 2 4 5"/><circle cx="12" cy="6.5" r="1.4"/><path d="M9 16h6"/>',
    construct: '<path d="M14 3l7 7-4 1-4-4z"/><path d="M12.5 9.5 5 17l-2 5 5-2 7.5-7.5"/>',
    'build-economic': '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    'build-military': '<path d="M12 3l7 2.8V11c0 4.8-3 7.9-7 10-4-2.1-7-5.2-7-10V5.8z"/><path d="M12 7v6M9.5 10h5"/>',
    repair: '<path d="M13.5 4.5 16 2l1.5 4.5L21 8l-2.5 2.5L20 14l-4.5-1.5L13 15l-1.5-4.5L8 9l2.5-2.5L9.5 3l4 1.5z"/><path d="M12 12v6M9 15h6"/>',
    deposit: '<path d="M4 5h16l-1.8 6H5.8z"/><path d="M12 11v5M9.2 13.4 12 16.2l2.8-2.8"/><path d="M4 20h16"/>',
    retreat: '<path d="M4 12 12 5l8 7"/><path d="M7 10v10h10V10"/><path d="M12 20v-5"/>',
    unload: '<path d="M4 13h16l-2 7H6z"/><path d="M12 3v8M8.5 7.5 12 11l3.5-3.5"/>',
    'gather-point': '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    cancel: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[kind] || ''}</svg>`;
}

/** Check if a stockpile covers all entries in a cost map. */
function canAfford(stockpile, cost) {
  if (!cost || typeof cost !== 'object') return true;
  if (!stockpile || typeof stockpile !== 'object') return false;
  for (const [resId, amt] of Object.entries(cost)) {
    const req = Number(amt) || 0;
    if (req > 0 && (Number(stockpile[resId]) || 0) < req) return false;
  }
  return true;
}

/** Format historical year (-8000 -> "8000 BCE", 1760 -> "1760 CE"). */
function formatEraYear(year) {
  if (!Number.isFinite(year)) return '';
  return year < 0 ? `${Math.abs(year)} BCE` : `${year} CE`;
}

/** Format a human-readable live status string for a single selected unit. */
function formatUnitAction(u) {
  if (!u) return 'Idle';
  const act = String(u.action || 'idle');
  if (u.targetDeerId != null) return 'Hunting Deer';
  switch (act) {
    case 'chop': return 'Chopping Wood';
    case 'mine': return 'Mining';
    case 'forage': return 'Foraging Food';
    case 'build': return 'Building';
    case 'haul': {
      const resLabel = u.carryType ? capitalize(String(u.carryType)) : 'Resources';
      return `Hauling ${resLabel}`;
    }
    case 'wait_transit': return 'Waiting at Bus Stop';
    case 'riding': {
      const vid = u.vehicleId ?? u.transit?.vehicleId;
      return vid != null ? `Riding Vehicle #${vid}` : 'Riding Vehicle';
    }
    case 'sleep': return 'Sleeping at Home';
    case 'attack': return 'Attacking';
    case 'walk': return 'Moving';
    case 'dead': return 'Fallen';
    default: return 'Idle';
  }
}

/** Check whether a unit is a military (non-civilian) unit. */
function isMilitaryUnit(u) {
  if (!u) return false;
  const def = UNIT_BY_ID[u.typeId];
  const role = u.role || def?.role || '';
  return role !== 'civilian' && u.typeId !== 'villager';
}

/** Determine whether a unit is supplied or low on supply. */
function isUnitLowSupply(u) {
  if (!u) return false;
  if (u.outOfSupply === true || u.supplied === false) return true;
  if (typeof u.supplyStatus === 'string' && u.supplyStatus.toLowerCase().includes('low')) return true;
  if (Number.isFinite(u.supply) && u.supply <= 0) return true;
  return false;
}

/** Find the best enemy target coordinates for Missile Silo or Aircraft Carrier strikes. */
function findBestEnemyTarget(state, originX, originY, { preferPriorityBuilding = false } = {}) {
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];

  if (preferPriorityBuilding) {
    let bestPriority = null;
    let bestPriorityDist = Infinity;
    let bestAnyBld = null;
    let bestAnyBldDist = Infinity;
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
      const d = Math.hypot((b.x || 0) - originX, (b.y || 0) - originY);
      const bDef = BUILDING_BY_ID[b.typeId];
      const isPriority = b.typeId === 'civic_center'
        || Boolean(bDef?.isWonder || bDef?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_'));
      if (isPriority && d < bestPriorityDist) {
        bestPriorityDist = d;
        bestPriority = b;
      }
      if (d < bestAnyBldDist) {
        bestAnyBldDist = d;
        bestAnyBld = b;
      }
    }
    const chosenBld = bestPriority || bestAnyBld;
    if (chosenBld) {
      return {
        x: Math.round(Number(chosenBld.x) || 0),
        y: Math.round(Number(chosenBld.y) || 0),
        label: BUILDING_BY_ID[chosenBld.typeId]?.name || chosenBld.typeId,
      };
    }
  }

  let bestUnit = null;
  let bestUnitDist = Infinity;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId === PLAYER_FACTION_ID || u.action === 'dead') continue;
    const d = Math.hypot((u.x || 0) - originX, (u.y || 0) - originY);
    if (d < bestUnitDist) {
      bestUnitDist = d;
      bestUnit = u;
    }
  }

  let bestBld = null;
  let bestBldDist = Infinity;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
    const d = Math.hypot((b.x || 0) - originX, (b.y || 0) - originY);
    if (d < bestBldDist) {
      bestBldDist = d;
      bestBld = b;
    }
  }

  if (bestUnit && (!bestBld || bestUnitDist <= bestBldDist)) {
    return {
      x: Math.round(Number(bestUnit.x) || 0),
      y: Math.round(Number(bestUnit.y) || 0),
      label: UNIT_BY_ID[bestUnit.typeId]?.name || bestUnit.typeId,
    };
  }
  if (bestBld) {
    return {
      x: Math.round(Number(bestBld.x) || 0),
      y: Math.round(Number(bestBld.y) || 0),
      label: BUILDING_BY_ID[bestBld.typeId]?.name || bestBld.typeId,
    };
  }
  return null;
}

/** Compute player population and pop cap from state without importing simulation internals. */
function computePlayerPop(state, faction) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  let pop = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
    const def = UNIT_BY_ID[u.typeId];
    pop += Number(def?.popCost) || 1;
  }

  let cap = 0;
  const eraIdx = Number(faction?.eraIndex) || 0;
  for (let i = 0; i <= eraIdx && i < CIV_ERAS.length; i++) {
    cap += Number(CIV_ERAS[i]?.popCapBonus) || 0;
  }
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== PLAYER_FACTION_ID || !b.completed) continue;
    if (b.hp !== undefined && b.hp <= 0) continue;
    const def = BUILDING_BY_ID[b.typeId];
    cap += Number(def?.popCap) || 0;
  }
  const unlocked = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  for (let i = 0; i < unlocked.length; i++) {
    const tech = TECH_BY_ID[unlocked[i]];
    if (tech?.effects?.popCapBonus) cap += Number(tech.effects.popCapBonus) || 0;
  }
  if (Number.isFinite(faction?.popCap) && faction.popCap > cap) {
    cap = faction.popCap;
  }
  return { pop, popCap: Math.max(10, Math.round(cap)) };
}

/** Count unlocked techs belonging to a specific era id. */
function countUnlockedInEra(unlockedSet, eraId) {
  let n = 0;
  for (let i = 0; i < CIV_TECHS.length; i++) {
    const t = CIV_TECHS[i];
    if (t.eraId === eraId && unlockedSet.has(t.id)) n++;
  }
  return n;
}

/** Read the diplomatic status and trade pact state between the player and a rival faction. */
function readDiplomacyRelation(state, rival) {
  const rid = rival?.id;
  const diplo = state?.civDiplomacy;
  const keyA = `${PLAYER_FACTION_ID}:${rid}`;
  const keyB = `${rid}:${PLAYER_FACTION_ID}`;
  const keyMinMax = PLAYER_FACTION_ID < rid ? keyA : keyB;

  let status = 'neutral';
  let tradePact = false;
  let score = Number(
    diplo?.scores?.[keyMinMax] ??
    diplo?.scores?.[keyA] ??
    diplo?.scores?.[rid] ??
    0,
  ) || 0;

  const rec =
    diplo?.relations?.[keyMinMax] ??
    diplo?.relations?.[keyA] ??
    diplo?.relations?.[keyB] ??
    diplo?.[keyMinMax] ??
    diplo?.[keyA] ??
    diplo?.[rid] ??
    rival?.diplomacy?.[PLAYER_FACTION_ID] ??
    null;

  if (typeof rec === 'string') {
    status = rec;
  } else if (rec && typeof rec === 'object') {
    status = String(rec.state ?? rec.status ?? rec.relation ?? 'neutral');
    tradePact = Boolean(rec.tradePact ?? rec.trade ?? false);
    const recScore = Number(rec.score ?? rec.relationScore ?? rec.trust);
    if (Number.isFinite(recScore)) score = recScore;
  }

  let normalized = status.toLowerCase();
  if (normalized === 'ally') normalized = 'alliance';
  if (diplo?.tradePacts) {
    if (diplo.tradePacts instanceof Set) {
      if (diplo.tradePacts.has(keyMinMax) || diplo.tradePacts.has(keyA) || diplo.tradePacts.has(rid)) tradePact = true;
    } else if (typeof diplo.tradePacts === 'object') {
      if (diplo.tradePacts[keyMinMax] || diplo.tradePacts[keyA] || diplo.tradePacts[rid]) tradePact = true;
    }
  }

  const safeStatus = ['war', 'neutral', 'peace', 'alliance'].includes(normalized) ? normalized : 'neutral';
  return { status: safeStatus, tradePact, score: Math.round(score) };
}

/** Compute live progress (0..100) for the 4 Civ+RTS Victory Paths. */
function computeVictoryPaths(state, faction) {
  const vic = state?.civVictory || {};
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);

  // 1. Singularity Core
  let singPct = Number(vic.singularityPct ?? vic.progress?.singularity);
  let singSub = 'Research Singularity Core & complete Singularity Core Site';
  if (!Number.isFinite(singPct)) {
    const hasTech = unlockedSet.has('singularity_core');
    const site = buildings.find((b) => b && b.factionId === PLAYER_FACTION_ID && b.typeId === 'singularity_core_site');
    if (site && site.completed) {
      singPct = 100;
      singSub = 'Singularity Core online!';
    } else if (site) {
      const work = Number(BUILDING_BY_ID.singularity_core_site?.buildWork) || 1200;
      const bPct = Math.min(100, Math.round(((Number(site.buildProgress) || 0) / Math.max(1, work)) * 100));
      singPct = Math.min(99, 50 + Math.round(bPct * 0.5));
      singSub = `Core site constructing (${bPct}%)`;
    } else if (hasTech) {
      singPct = 50;
      singSub = 'Tech unlocked — construct Singularity Core Site';
    } else {
      singPct = Math.min(45, Math.round((unlockedSet.size / Math.max(1, CIV_TECHS.length)) * 45));
      singSub = `${unlockedSet.size}/${CIV_TECHS.length} techs unlocked`;
    }
  }

  // 2. Military Conquest
  let conqPct = Number(vic.conquestPct ?? vic.progress?.conquest);
  let conqSub = 'Defeat all rival Civic Centers';
  if (!Number.isFinite(conqPct)) {
    const rivals = factions.filter((f) => {
      if (!f || f.id === PLAYER_FACTION_ID || f.isPlayer) return false;
      const diploInfo = getDiplomacyInfo(state, f.id);
      return diploInfo.status !== 'alliance';
    });
    if (rivals.length === 0) {
      conqPct = 0;
      conqSub = 'No active rival civilizations';
    } else {
      let defeated = 0;
      for (let i = 0; i < rivals.length; i++) {
        const rid = rivals[i].id;
        const aliveCC = buildings.some(
          (b) => b && b.factionId === rid && b.typeId === 'civic_center' && (b.hp === undefined || b.hp > 0),
        );
        if (!aliveCC) defeated++;
      }
      conqPct = Math.round((defeated / rivals.length) * 100);
      conqSub = `${defeated} / ${rivals.length} rival capitals defeated`;
    }
  }

  // 3. 65% Territory Domination
  let terrPct = Number(vic.territoryPct ?? vic.progress?.territory);
  let terrSub = 'Control 65% of map territory';
  if (!Number.isFinite(terrPct)) {
    const owners = state?.civTerritory?.owners;
    if (owners && typeof owners.length === 'number' && owners.length > 0) {
      let playerTiles = 0;
      for (let i = 0; i < owners.length; i++) {
        if (owners[i] === PLAYER_FACTION_ID) playerTiles++;
      }
      const share = (playerTiles / owners.length) * 100;
      terrPct = Math.min(100, Math.round((share / 65) * 100));
      terrSub = `${share.toFixed(1)}% / 65.0% territory owned`;
    } else {
      terrPct = 0;
      terrSub = '0.0% / 65.0% territory owned';
    }
  }

  // 4. Economic / Transit Dominance
  let econPct = Number(vic.economicPct ?? vic.progress?.economic);
  let econSub = 'Reach 5000 Gold + 50 Transit Deliveries (or 3000 Science + Era 6)';
  if (!Number.isFinite(econPct)) {
    const sp = faction?.stockpile || {};
    const gold = Number(sp.gold) || 0;
    const science = Number(sp.science) || 0;
    const deliveries = Number(state?.civStats?.transitDeliveries) || 0;
    const eraIndex = Number(faction?.eraIndex) || 0;
    const tradeScore = (Math.min(1, gold / 5000) + Math.min(1, deliveries / 50)) * 50;
    const sciScore = (Math.min(1, science / 3000) + Math.min(1, eraIndex / 6)) * 50;
    econPct = Math.min(100, Math.round(Math.max(tradeScore, sciScore)));
    econSub = `Deliveries: ${deliveries}/50 • Gold: ${Math.floor(gold)}/5000`;
  }

  const winnerId = vic.winnerFactionId ?? vic.winner ?? null;
  const winnerFaction = winnerId != null ? factions.find((f) => f && f.id === winnerId) : null;
  const winnerName = vic.winnerName || winnerFaction?.name || (winnerId != null ? `Faction #${winnerId}` : null);
  const victoryType = vic.victoryType || vic.type || vic.path || null;

  // 5. Wonder Victory (wonderPoints / wonderTarget)
  const rawWonderTarget = Number(vic.wonderTarget ?? vic.progress?.wonderTarget ?? vic.factions?.[PLAYER_FACTION_ID]?.wonderTarget);
  const wonderTarget = Number.isFinite(rawWonderTarget) && rawWonderTarget > 0 ? rawWonderTarget : 6;
  let wonderPoints = Number(vic.wonderPoints ?? vic.progress?.wonderPoints ?? vic.factions?.[PLAYER_FACTION_ID]?.wonderPoints);
  if (!Number.isFinite(wonderPoints)) {
    wonderPoints = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== PLAYER_FACTION_ID || !b.completed) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      const bDef = BUILDING_BY_ID[b.typeId];
      if (bDef?.isWonder || bDef?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_')) {
        wonderPoints += Number(bDef?.wonderPoints) || 1;
      }
    }
  }
  const explicitWonderPct = Number(vic.wonderPct ?? vic.progress?.wonder);
  const wonderPct = Number.isFinite(explicitWonderPct)
    ? explicitWonderPct
    : Math.min(100, Math.round((wonderPoints / Math.max(1, wonderTarget)) * 100));
  const wonderSub = wonderPoints >= wonderTarget
    ? `${wonderPoints} / ${wonderTarget} Wonder Points — Wonder Victory ready!`
    : `${wonderPoints} / ${wonderTarget} Wonder Points built`;

  return {
    winnerId,
    winnerName,
    victoryType,
    paths: [
      { id: 'wonder', name: '🏛️ Wonder Victory', pct: Math.max(0, Math.min(100, Math.round(wonderPct))), sub: wonderSub },
      { id: 'singularity', name: 'Singularity Core', pct: Math.max(0, Math.min(100, Math.round(singPct))), sub: singSub },
      { id: 'conquest', name: 'Military Conquest', pct: Math.max(0, Math.min(100, Math.round(conqPct))), sub: conqSub },
      { id: 'territory', name: '65% Territory Domination', pct: Math.max(0, Math.min(100, Math.round(terrPct))), sub: terrSub },
      { id: 'economic', name: 'Economic & Transit Dominance', pct: Math.max(0, Math.min(100, Math.round(econPct))), sub: econSub },
    ],
  };
}

/** Center the renderer camera on a map tile `(x, y)`. */
function focusCameraOnTile(game, renderer, x, y) {
  if (!renderer?.camera || typeof renderer.camera.centerOn !== 'function') return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  let h = 0;
  if (game && typeof game.inBounds === 'function' && game.inBounds(rx, ry) && typeof game.tile === 'function') {
    const tile = game.tile(rx, ry);
    if (tile && Number.isFinite(tile.height)) h = tile.height;
  }
  renderer.camera.centerOn(x, y, h);
}

/**
 * Create the Civilization + RTS HUD overlay, command bar, live inspector,
 * Industrial Tech Tree modal, and Diplomacy & Victory modal.
 *
 * @param {{
 *   game: any,
 *   renderer: any,
 *   rtsController: any,
 *   container?: HTMLElement | null,
 * }} opts
 */
export function createCivRtsHud({ game, renderer, rtsController, splineBuildTool, container, onToolClear, onToolbarRefresh } = {}) {
  let currentGame = game || null;
  let idleCycleIndex = 0;
  let techModalOpen = false;
  let diploModalOpen = false;
  let warStatsModalOpen = false;
  let skirmishModalOpen = false;
  let objectivesModalOpen = false;
  let victorySummaryModalOpen = false;
  let victorySummaryAutoOpened = false;
  let lastSelSignature = '';
  // Campaign split panels: active build-menu tab, plus a selection harvested
  // from state.civSelectedUnitIds / unit.selected flags (the campaign
  // verification path sets those directly, bypassing the RTS controller).
  let activeCampaignBuildTab = 'shelters';
  let campaignExternalSelIds = [];
  let campaignArmedOrder = null;
  let lastTechSignature = '';
  let lastDiploSignature = '';
  let lastWarStatsSignature = '';
  let lastObjectivesSignature = '';
  let lastVictorySummarySignature = '';

  const getPlayerFaction = () => {
    const factions = currentGame?.state?.civFactions;
    if (!Array.isArray(factions)) return null;
    return factions.find((f) => f && (f.id === PLAYER_FACTION_ID || f.isPlayer)) || factions[0] || null;
  };

  let extraBuildingById = null;
  let onStartBuildUpdated = null;

  function canStartBuildDef(b) {
    if (!b) return false;
    const state = currentGame?.state;
    if (!state?.settings?.civRtsMode) return false;
    const faction = getPlayerFaction();
    if (!faction) return false;
    const eraIdx = Number(faction.eraIndex) || 0;
    const reqEraIdx = typeof b.eraIndex === 'number' ? b.eraIndex : (ERA_BY_ID[b.eraId]?.index ?? 0);
    if (eraIdx < reqEraIdx) return false;
    const reqTech = b.techReq ?? b.requiresTech ?? b.requiredTech ?? null;
    if (reqTech) {
      const unlocked = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : [];
      if (!unlocked.includes(reqTech)) return false;
    }
    if (!canAfford(faction.stockpile || {}, b.cost)) return false;
    return true;
  }

  function startBuild(typeId) {
    if (typeof typeId !== 'string' || !typeId) return false;
    const b = extraBuildingById?.[typeId] || BUILDING_BY_ID[typeId] || null;
    if (!b) return false;
    const state = currentGame?.state;
    if (!state?.settings?.civRtsMode) return false;
    const curPending = rtsController?.getSelection?.()?.pendingBuildTypeId;
    const nextPending = curPending === b.id ? null : b.id;
    if (nextPending !== null && !canStartBuildDef(b)) return false;
    splineBuildTool?.disarm?.();
    onToolClear?.();
    rtsController?.setPendingBuild?.(nextPending);
    onToolbarRefresh?.();
    playCivSfx('select');
    onStartBuildUpdated?.();
    return true;
  }

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    return {
      el: null,
      update() {
        drainSfxQueue(currentGame?.state);
      },
      setGame(nextGame) { currentGame = nextGame || null; },
      startBuild,
      openTechTree() { techModalOpen = true; },
      closeTechTree() { techModalOpen = false; },
      toggleTechTree() { techModalOpen = !techModalOpen; },
      openDiplomacy() { diploModalOpen = true; },
      closeDiplomacy() { diploModalOpen = false; },
      toggleDiplomacy() { diploModalOpen = !diploModalOpen; },
      openWarStats() { warStatsModalOpen = true; },
      closeWarStats() { warStatsModalOpen = false; },
      toggleWarStats() { warStatsModalOpen = !warStatsModalOpen; },
      openSkirmish() { skirmishModalOpen = true; },
      closeSkirmish() { skirmishModalOpen = false; },
      toggleSkirmish() { skirmishModalOpen = !skirmishModalOpen; },
      openObjectives() { objectivesModalOpen = true; },
      closeObjectives() { objectivesModalOpen = false; },
      toggleObjectives() { objectivesModalOpen = !objectivesModalOpen; },
      openVictorySummary() { victorySummaryModalOpen = true; },
      closeVictorySummary() { victorySummaryModalOpen = false; },
      toggleVictorySummary() { victorySummaryModalOpen = !victorySummaryModalOpen; },
      destroy() {},
    };
  }

  /** Drain `state.civSfxQueue` and trigger procedural Web Audio SFX. */
  function drainSfxQueue(state) {
    const queue = state?.civSfxQueue;
    if (!Array.isArray(queue) || queue.length === 0) return;
    const batch = queue.splice(0, queue.length);
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      if (typeof item === 'string') {
        playCivSfx(item);
      } else if (item && typeof item === 'object' && typeof item.kind === 'string') {
        playCivSfx(item.kind, item);
      }
    }
  }

  // ---- Root Container ----
  const root = document.createElement('div');
  root.className = 'civ-rts-hud';
  root.hidden = true;

  // ---- 1. Top Resource / Era / Day-Night Bar ----
  const topbar = document.createElement('div');
  topbar.className = 'civ-rts-topbar';

  const resGroup = document.createElement('div');
  resGroup.className = 'civ-rts-res-group';
  /** @type {Record<string, HTMLElement>} */
  const resValEls = {};
  for (let i = 0; i < CIV_RESOURCES.length; i++) {
    const res = CIV_RESOURCES[i];
    const pill = document.createElement('div');
    pill.className = 'civ-rts-pill';
    pill.title = res.name;
    pill.dataset.res = res.id;
    const ic = document.createElement('span');
    ic.className = 'civ-res-icon';
    ic.textContent = res.icon;
    const val = document.createElement('span');
    val.className = 'civ-res-val';
    val.textContent = '0';
    pill.append(ic, val);
    resGroup.appendChild(pill);
    resValEls[res.id] = val;
  }

  const sep1 = document.createElement('div');
  sep1.className = 'civ-rts-sep';

  const metaGroup = document.createElement('div');
  metaGroup.className = 'civ-rts-meta-group';

  const popPill = document.createElement('div');
  popPill.className = 'civ-rts-pill';
  popPill.title = 'Population / Capacity';
  popPill.textContent = '👥 0/15';

  const eraPill = document.createElement('div');
  eraPill.className = 'civ-rts-pill civ-era-pill';
  eraPill.title = 'Current Civilization Era';
  eraPill.textContent = 'Stone Age';

  const clockPill = document.createElement('div');
  clockPill.className = 'civ-rts-pill civ-clock-pill';
  clockPill.title = '24-Hour Day/Night Cycle';
  clockPill.textContent = '☀️ 07:00 Day';

  const transitPill = document.createElement('div');
  transitPill.className = 'civ-rts-pill civ-transit-pill';
  transitPill.title = 'Transit Boardings & Completed Transit Deliveries';
  transitPill.textContent = '🚌 0 • 📦 0';

  const fleetPill = document.createElement('div');
  fleetPill.className = 'civ-rts-pill civ-fleet-pill';
  fleetPill.dataset.control = 'unified-fleet-counters';
  fleetPill.title = 'Active Trains, Buses/Trucks/Cars, Planes, Ships, and Chariots/Units';
  fleetPill.textContent = '🚆 0 · 🚌 0 · ✈️ 0 · 🚢 0 · 🛞 0/0';

  const battlePill = document.createElement('div');
  battlePill.className = 'civ-rts-pill civ-battle-pill';
  battlePill.dataset.control = 'battle-tracker';
  battlePill.title = 'Live Battle Strength (Blue vs Red active military units)';
  battlePill.hidden = true;

  metaGroup.append(popPill, eraPill, clockPill, transitPill, fleetPill, battlePill);

  const sep2 = document.createElement('div');
  sep2.className = 'civ-rts-sep';

  const actGroup = document.createElement('div');
  actGroup.className = 'civ-rts-act-group';

  // Idle Villager focus button
  const idleBtn = document.createElement('button');
  idleBtn.type = 'button';
  idleBtn.className = 'civ-rts-btn civ-btn-idle';
  idleBtn.title = 'Select and focus next idle villager (.)';
  const idleLabel = document.createElement('span');
  idleLabel.textContent = 'Idle';
  const idleBadge = document.createElement('span');
  idleBadge.className = 'civ-rts-badge';
  idleBadge.textContent = '0';
  idleBtn.append(idleLabel, idleBadge);
  idleBtn.addEventListener('click', () => {
    if (typeof rtsController?.focusNextIdleVillager === 'function') {
      rtsController.focusNextIdleVillager();
      update();
      return;
    }
    const units = Array.isArray(currentGame?.state?.civUnits) ? currentGame.state.civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === PLAYER_FACTION_ID && u.typeId === 'villager' && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return;
    const target = idleVillagers[idleCycleIndex % idleVillagers.length];
    idleCycleIndex = (idleCycleIndex + 1) % idleVillagers.length;
    rtsController?.selectUnits?.([target.id]);
    focusCameraOnTile(currentGame, renderer, target.x, target.y);
    update();
  });

  // Tech Tree button
  const techBtn = document.createElement('button');
  techBtn.type = 'button';
  techBtn.className = 'civ-rts-btn';
  techBtn.textContent = '🔬 Tech Tree';
  techBtn.title = 'Open the research tree';
  techBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleTechTree();
  });

  // Diplomacy & Tribute / Victory button
  const diploBtn = document.createElement('button');
  diploBtn.type = 'button';
  diploBtn.className = 'civ-rts-btn';
  diploBtn.dataset.action = 'diplomacy';
  diploBtn.textContent = '🤝 Diplomacy';
  diploBtn.title = 'Manage Diplomacy, Tributes, Trade Pacts, and Victory Paths';
  diploBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleDiplomacy();
  });

  // Model Showcase / Codex button
  const modelsBtn = document.createElement('button');
  modelsBtn.type = 'button';
  modelsBtn.className = 'civ-rts-btn';
  modelsBtn.textContent = '🎨 Models';
  modelsBtn.title = 'Open Model Showcase & Animation Codex (Units, Buildings, Spline Vehicles)';
  modelsBtn.addEventListener('click', () => {
    playCivSfx('select');
    openCivModelViewer(currentGame);
  });

  // Advance Era button
  const eraAdvBtn = document.createElement('button');
  eraAdvBtn.type = 'button';
  eraAdvBtn.className = 'civ-rts-btn civ-btn-brass';
  eraAdvBtn.textContent = '⬆️ Advance Era';
  eraAdvBtn.addEventListener('click', () => {
    if (!currentGame) return;
    const fn = currentGame.civAdvanceEra;
    if (typeof fn !== 'function') return;
    const res = fn.length >= 1 ? fn.call(currentGame, PLAYER_FACTION_ID) : fn.call(currentGame);
    if (res && res.ok !== false) {
      const idx = Number(res.eraIndex ?? getPlayerFaction()?.eraIndex) || 0;
      playCivSfx('era_up', { eraIndex: idx });
      lastTechSignature = '';
      lastDiploSignature = '';
    lastWarStatsSignature = '';
      update();
    }
  });

  // 500 vs 500 Mass War Launch button
  const massWarBtn = document.createElement('button');
  massWarBtn.type = 'button';
  massWarBtn.className = 'civ-rts-btn civ-btn-war';
  massWarBtn.dataset.action = 'spawn-mass-war';
  massWarBtn.textContent = '⚔️ 500v500 War';
  massWarBtn.title = 'Launch a 500 vs 500 multi-era pitched battle';
  massWarBtn.addEventListener('click', () => {
    if (!currentGame) return;
    if (typeof currentGame.dispatch === 'function') {
      currentGame.dispatch('civSpawnMassWar', { perSide: 500 });
    } else if (typeof currentGame.civSpawnMassWar === 'function') {
      currentGame.civSpawnMassWar({ perSide: 500 });
    } else {
      return;
    }
    playCivSfx('order');
    lastSelSignature = '';
    update();
  });

  // War Analytics & Battle Telemetry button
  const warStatsBtn = document.createElement('button');
  warStatsBtn.type = 'button';
  warStatsBtn.className = 'civ-rts-btn';
  warStatsBtn.dataset.action = 'war-stats';
  warStatsBtn.textContent = '📊 War Stats';
  warStatsBtn.title = 'Open Live War Analytics & Battle Telemetry';
  warStatsBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleWarStats();
  });

  // Skirmish Map Preset Picker button
  const skirmishBtn = document.createElement('button');
  skirmishBtn.type = 'button';
  skirmishBtn.className = 'civ-rts-btn';
  skirmishBtn.dataset.action = 'skirmish';
  skirmishBtn.textContent = '🗺️ Skirmish';
  skirmishBtn.title = 'Choose and launch a Skirmish Map Preset';
  skirmishBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleSkirmish();
  });

  // Objectives Tracker button
  const objectivesBtn = document.createElement('button');
  objectivesBtn.type = 'button';
  objectivesBtn.className = 'civ-rts-btn';
  objectivesBtn.dataset.action = 'objectives';
  objectivesBtn.textContent = '🎯 Objectives';
  objectivesBtn.title = 'View Scenario Objectives & Victory Progress';
  objectivesBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleObjectives();
  });

  // Victory Summary button
  const summaryBtn = document.createElement('button');
  summaryBtn.type = 'button';
  summaryBtn.className = 'civ-rts-btn';
  summaryBtn.dataset.action = 'victory-summary';
  summaryBtn.textContent = '🏆 Summary';
  summaryBtn.title = 'Open Match Victory Summary & Faction Breakdown';
  summaryBtn.addEventListener('click', () => {
    playCivSfx('select');
    toggleVictorySummary();
  });

  let chronicleOpen = false;
  let lastChronicleSignature = '';

  const chronicleBtn = document.createElement('button');
  chronicleBtn.type = 'button';
  chronicleBtn.className = 'civ-rts-btn civ-chronicle-btn';
  chronicleBtn.dataset.action = 'chronicle';
  chronicleBtn.textContent = '📜 Chronicle';
  chronicleBtn.title = 'Toggle Civilization Chronicle Log';
  chronicleBtn.addEventListener('click', () => {
    playCivSfx('select');
    chronicleOpen = !chronicleOpen;
    chroniclePopover.hidden = !chronicleOpen;
    if (chronicleOpen) {
      lastChronicleSignature = '';
      renderChroniclePopover(currentGame?.state);
    }
  });

  actGroup.append(idleBtn, techBtn, diploBtn, modelsBtn, skirmishBtn, objectivesBtn, summaryBtn, chronicleBtn, massWarBtn, warStatsBtn, eraAdvBtn);
  topbar.append(resGroup, sep1, metaGroup, sep2, actGroup);

  // ---- 2. Bottom RTS Command Bar (Build + Selected Building Train Queue + Inspector) ----
  const cmdbar = document.createElement('div');
  cmdbar.className = 'civ-rts-cmdbar';

  const buildSection = document.createElement('div');
  buildSection.className = 'civ-cmd-section civ-cmd-build';

  const buildHeader = document.createElement('div');
  buildHeader.className = 'civ-cmd-header';
  const buildTitle = document.createElement('span');
  buildTitle.textContent = 'Unified Transit & Civ';

  const unifiedCounters = document.createElement('div');
  unifiedCounters.className = 'civ-unified-counters';
  const trainCountEl = document.createElement('span');
  trainCountEl.className = 'civ-unified-counter';
  trainCountEl.dataset.counter = 'trains';
  trainCountEl.textContent = '🚆 Trains: 0';
  const roadVehCountEl = document.createElement('span');
  roadVehCountEl.className = 'civ-unified-counter';
  roadVehCountEl.dataset.counter = 'road-vehicles';
  roadVehCountEl.textContent = '🚌 Bus/Truck/Car: 0';
  const planeCountEl = document.createElement('span');
  planeCountEl.className = 'civ-unified-counter';
  planeCountEl.dataset.counter = 'planes';
  planeCountEl.textContent = '✈️ Planes: 0';
  const shipCountEl = document.createElement('span');
  shipCountEl.className = 'civ-unified-counter';
  shipCountEl.dataset.counter = 'ships';
  shipCountEl.textContent = '🚢 Ships: 0';
  const unitCountEl = document.createElement('span');
  unitCountEl.className = 'civ-unified-counter';
  unitCountEl.dataset.counter = 'chariots-units';
  unitCountEl.textContent = '🛞 Chariots: 0 · ⚔️ Units: 0';
  unifiedCounters.append(trainCountEl, roadVehCountEl, planeCountEl, shipCountEl, unitCountEl);

  const cancelBuildBtn = document.createElement('button');
  cancelBuildBtn.type = 'button';
  cancelBuildBtn.className = 'civ-rts-btn';
  cancelBuildBtn.textContent = 'Cancel Build';
  cancelBuildBtn.hidden = true;
  cancelBuildBtn.addEventListener('click', () => {
    rtsController?.setPendingBuild?.(null);
    splineBuildTool?.disarm?.();
    update();
  });
  buildHeader.append(buildTitle, unifiedCounters, cancelBuildBtn);

  // Unified Transit & Civ Tabs + Direct Action Strip
  let activeUnifiedTab = 'all';
  const unifiedTabsBar = document.createElement('div');
  unifiedTabsBar.className = 'civ-unified-tabs';
  unifiedTabsBar.setAttribute('role', 'tablist');

  const unifiedTabDefs = [
    { id: 'all', label: 'All' },
    { id: 'transit', label: 'Transit' },
    { id: 'civ', label: 'Civ & Military' },
    { id: 'wonders', label: 'Wonders & Tech' },
  ];
  /** @type {Map<string, HTMLButtonElement>} */
  const unifiedTabBtns = new Map();

  const unifiedActionsRow = document.createElement('div');
  unifiedActionsRow.className = 'civ-unified-actions';

  function setUnifiedTab(tabId) {
    activeUnifiedTab = tabId;
    for (const [id, btn] of unifiedTabBtns.entries()) {
      const on = id === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    update();
  }

  for (let i = 0; i < unifiedTabDefs.length; i++) {
    const td = unifiedTabDefs[i];
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.role = 'tab';
    tb.className = td.id === activeUnifiedTab ? 'civ-unified-tab is-active' : 'civ-unified-tab';
    tb.dataset.unifiedTab = td.id;
    tb.setAttribute('aria-selected', td.id === activeUnifiedTab ? 'true' : 'false');
    tb.textContent = td.label;
    tb.addEventListener('click', () => {
      playCivSfx('select');
      setUnifiedTab(td.id);
    });
    unifiedTabsBar.appendChild(tb);
    unifiedTabBtns.set(td.id, tb);
  }

  function spawnUnifiedSplineVehicle(kind, vehicleType, modelId, label, opts = {}) {
    const state = currentGame?.state;
    if (!state) return;
    const segs = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
    const seg = segs.find((s) => s && s.kind === kind) || null;
    if (!seg) {
      // No matching spline road/rail built yet — arm the appropriate spline build tool
      rtsController?.setPendingBuild?.(null);
      splineBuildTool?.arm?.(kind);
      playCivSfx('select');
      update();
      return;
    }
    const eraIdx = Number(getPlayerFaction()?.eraIndex) || 0;
    const resolvedModelId = modelId || (kind === 'rail'
      ? (eraIdx <= 4 ? 'steam_train' : eraIdx === 5 ? 'diesel_train' : eraIdx === 6 ? 'bullet_train' : 'maglev_train')
      : (eraIdx <= 3 ? 'carriage' : eraIdx === 4 ? 'city_bus' : eraIdx === 5 ? 'articulated_bus' : 'auto_shuttle'));
    const spec = {
      kind,
      vehicleType,
      modelId: resolvedModelId,
      factionId: PLAYER_FACTION_ID,
      name: label,
      startNodeId: seg.fromNodeId ?? seg.a,
      destNodeId: seg.toNodeId ?? seg.b,
      cars: Number.isFinite(opts.cars) ? opts.cars : (kind === 'rail' ? 3 : 1),
      speed: Number.isFinite(opts.speed) ? opts.speed : (kind === 'rail' ? 0.16 : 0.13),
      capacity: Number.isFinite(opts.capacity) ? opts.capacity : (kind === 'rail' ? 48 : vehicleType === 'bus' ? 24 : vehicleType === 'truck' ? 16 : 4),
    };
    if (typeof currentGame?.spawnUnifiedTransitVehicle === 'function') {
      currentGame.spawnUnifiedTransitVehicle(spec);
    } else if (typeof currentGame?.dispatch === 'function') {
      currentGame.dispatch('spawnUnifiedTransitVehicle', spec);
    } else if (typeof currentGame?.spawnSplineTrainOrBus === 'function') {
      currentGame.spawnSplineTrainOrBus(spec);
    }
    playCivSfx('order');
    update();
  }

  function trainUnifiedCivUnit(candidateTypeIds, preferredBuildingIds, fallbackBuildId) {
    const state = currentGame?.state;
    const faction = getPlayerFaction();
    if (!state || !faction) return;
    const eraIdx = Number(faction.eraIndex) || 0;
    const unlockedSet = new Set(Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : []);
    const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
    const playerBuildings = buildings.filter(
      (b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0,
    );

    let chosenTypeId = null;
    for (let i = 0; i < candidateTypeIds.length; i++) {
      const uDef = UNIT_BY_ID[candidateTypeIds[i]];
      if (!uDef) continue;
      const reqEra = uDef.eraIndex ?? uDef.era ?? 0;
      const reqTech = uDef.techReq ?? uDef.techRequired ?? uDef.requiresTech ?? null;
      if (eraIdx >= reqEra && (!reqTech || unlockedSet.has(reqTech))) {
        chosenTypeId = uDef.id;
        break;
      }
    }
    if (!chosenTypeId) chosenTypeId = candidateTypeIds[candidateTypeIds.length - 1];

    let trainer = null;
    for (let i = 0; i < preferredBuildingIds.length && !trainer; i++) {
      trainer = playerBuildings.find((b) => b.typeId === preferredBuildingIds[i]) || null;
    }
    if (!trainer) {
      trainer = playerBuildings.find((b) => b.typeId === 'civic_center') || playerBuildings[0] || null;
    }
    if (!trainer) {
      if (fallbackBuildId) {
        splineBuildTool?.disarm?.();
        rtsController?.setPendingBuild?.(fallbackBuildId);
      }
      playCivSfx('select');
      update();
      return;
    }

    const res = currentGame?.civTrain?.(trainer.id, chosenTypeId);
    if (res && res.ok !== false) {
      playCivSfx('order');
    } else if (fallbackBuildId && res?.reason === 'invalid_building') {
      splineBuildTool?.disarm?.();
      rtsController?.setPendingBuild?.(fallbackBuildId);
      playCivSfx('select');
    }
    lastSelSignature = '';
    update();
  }

  function makeUnifiedActionBtn(actionId, group, label, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-unified-action-btn';
    btn.dataset.unifiedAction = actionId;
    btn.dataset.unifiedGroup = group;
    btn.title = title;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    unifiedActionsRow.appendChild(btn);
    return btn;
  }

  // Transit actions
  const uBuildRoadBtn = makeUnifiedActionBtn('build-road', 'transit', 'Build Road', 'Draw free-form spline road', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
    if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === 'road' && !curBridge) splineBuildTool.disarm();
    else if (splineBuildTool?.arm) splineBuildTool.arm('road');
    else currentGame?.setTool?.('road');
    playCivSfx('select');
    update();
    onToolbarRefresh?.();
  });
  const uBuildRailBtn = makeUnifiedActionBtn('build-rail', 'transit', 'Build Rail', 'Draw free-form spline railway', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
    if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === 'rail' && !curBridge) splineBuildTool.disarm();
    else if (splineBuildTool?.arm) splineBuildTool.arm('rail');
    else currentGame?.setTool?.('rail');
    playCivSfx('select');
    update();
    onToolbarRefresh?.();
  });
  const uSpawnTrainBtn = makeUnifiedActionBtn('spawn-train', 'transit', 'Spawn Train', 'Spawn a multi-car train on your spline railway', () => {
    spawnUnifiedSplineVehicle('rail', 'train', null, 'Express Train', { cars: 3, speed: 0.16, capacity: 48 });
  });
  const uSpawnBusBtn = makeUnifiedActionBtn('spawn-bus', 'transit', 'Spawn Bus', 'Spawn a city bus on your spline road', () => {
    const eraIdx = Number(getPlayerFaction()?.eraIndex) || 0;
    spawnUnifiedSplineVehicle('road', 'bus', eraIdx >= 5 ? 'articulated_bus' : 'city_bus', 'City Bus', { cars: 1, speed: 0.13, capacity: 28 });
  });
  const uSpawnTruckBtn = makeUnifiedActionBtn('spawn-truck', 'transit', 'Spawn Truck', 'Spawn a cargo truck on your spline road', () => {
    spawnUnifiedSplineVehicle('road', 'truck', 'cargo_truck', 'Cargo Truck', { cars: 1, speed: 0.11, capacity: 20 });
  });
  const uSpawnCarBtn = makeUnifiedActionBtn('spawn-car', 'transit', 'Spawn Car', 'Spawn a road car / shuttle on your spline road', () => {
    spawnUnifiedSplineVehicle('road', 'car', 'city_car', 'City Car', { cars: 1, speed: 0.16, capacity: 4 });
  });
  const uBuildBridgeBtn = makeUnifiedActionBtn('build-bridge', 'transit', 'Build Bridge', 'Build a road/rail bridge across water or arm bridge placement', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    if (typeof splineBuildTool?.arm === 'function') {
      const curBridge = typeof splineBuildTool.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
      if (splineBuildTool.isArmed?.() && curBridge) {
        splineBuildTool.disarm();
      } else {
        splineBuildTool.arm('road', { isBridge: true, elevated: true });
      }
      playCivSfx('select');
      update();
      onToolbarRefresh?.();
      return;
    }
    if (typeof currentGame?.buildUnifiedBridgeSegment === 'function') {
      const faction = getPlayerFaction();
      const cx = Number.isFinite(faction?.capitalX) ? faction.capitalX : 24;
      const cy = Number.isFinite(faction?.capitalY) ? faction.capitalY : 24;
      const res = currentGame.buildUnifiedBridgeSegment(
        { x: cx - 3, y: cy, z: 1 },
        { x: cx + 3, y: cy, z: 1 },
        { kind: 'road', isBridge: true, elevated: true, factionId: PLAYER_FACTION_ID },
      );
      if (res && res.ok !== false) {
        playCivSfx('order');
        update();
        return;
      }
    }
    currentGame?.setTool?.('viaduct');
    playCivSfx('select');
    update();
  });
  const uSpawnPlaneBtn = makeUnifiedActionBtn('spawn-cargo-plane', 'transit', 'Spawn Cargo Plane', 'Spawn a Cargo Plane or arm Airfield/Airport placement', () => {
    if (typeof currentGame?.spawnUnifiedAirOrNavalCraft === 'function') {
      const res = currentGame.spawnUnifiedAirOrNavalCraft({ kind: 'air', craftType: 'cargo_plane', factionId: PLAYER_FACTION_ID });
      if (res && res.ok !== false) {
        playCivSfx('order');
        update();
        return;
      }
    }
    splineBuildTool?.disarm?.();
    const blds = Array.isArray(currentGame?.state?.civBuildings) ? currentGame.state.civBuildings : [];
    const hasAirfield = blds.some((b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0 && b.typeId === 'military_airfield');
    if (hasAirfield || (Array.isArray(currentGame?.state?.airports) && currentGame.state.airports.length > 0)) {
      currentGame?.setTool?.('airport');
    } else if (BUILDING_BY_ID.military_airfield) {
      rtsController?.setPendingBuild?.('military_airfield');
    } else {
      currentGame?.setTool?.('airport');
    }
    playCivSfx('select');
    update();
  });
  const uSpawnShipBtn = makeUnifiedActionBtn('spawn-cargo-ship', 'transit', 'Spawn Cargo Ship', 'Spawn a Cargo Ship or arm Shipyard/Dock placement', () => {
    if (typeof currentGame?.spawnUnifiedAirOrNavalCraft === 'function') {
      const res = currentGame.spawnUnifiedAirOrNavalCraft({ kind: 'naval', craftType: 'cargo_ship', factionId: PLAYER_FACTION_ID });
      if (res && res.ok !== false) {
        playCivSfx('order');
        update();
        return;
      }
    }
    splineBuildTool?.disarm?.();
    const blds = Array.isArray(currentGame?.state?.civBuildings) ? currentGame.state.civBuildings : [];
    const shipyard = blds.find((b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0 && b.typeId === 'shipyard');
    if (shipyard && typeof currentGame?.civTrain === 'function') {
      const res = currentGame.civTrain(shipyard.id, 'transport_ship');
      if (res && res.ok !== false) {
        playCivSfx('order');
        update();
        return;
      }
    }
    if (BUILDING_BY_ID.shipyard && !shipyard) {
      rtsController?.setPendingBuild?.('shipyard');
    } else {
      currentGame?.setTool?.('dock');
    }
    playCivSfx('select');
    update();
  });

  // Civ & Military actions
  const uTrainChariotBtn = makeUnifiedActionBtn('train-chariot', 'civ', 'Train Chariot', 'Train a War Chariot at Chariot Stable', () => {
    trainUnifiedCivUnit(['war_chariot'], ['chariot_stable', 'civic_center'], 'chariot_stable');
  });
  const uTrainInfantryBtn = makeUnifiedActionBtn('train-infantry', 'civ', 'Train Infantry', 'Train best unlocked Infantry at Barracks', () => {
    trainUnifiedCivUnit(['musketeer', 'swordsman', 'spearman', 'militia'], ['barracks', 'civic_center'], 'barracks');
  });
  const uTrainArchersBtn = makeUnifiedActionBtn('train-archers', 'civ', 'Train Archers', 'Train Archers / Horse Archers at Archery Range', () => {
    trainUnifiedCivUnit(['horse_archer', 'archer'], ['archery_range', 'chariot_stable', 'barracks', 'civic_center'], 'archery_range');
  });
  const uBuildGatehouseBtn = makeUnifiedActionBtn('build-gatehouse', 'civ', 'Gatehouse', 'Place a fortified Gatehouse defense structure', () => {
    splineBuildTool?.disarm?.();
    const targetId = BUILDING_BY_ID.gatehouse ? 'gatehouse' : (HUD_BUILDING_BY_ID.gatehouse ? 'gatehouse' : 'watchtower');
    const curPending = rtsController?.getSelection?.()?.pendingBuildTypeId;
    onToolClear?.();
    rtsController?.setPendingBuild?.(curPending === targetId ? null : targetId);
    onToolbarRefresh?.();
    playCivSfx('select');
    update();
  });
  const uBuildStructuresBtn = makeUnifiedActionBtn('build-structures', 'civ', 'Build Structures', 'Show Civ & Military structures in build palette', () => {
    playCivSfx('select');
    setUnifiedTab('civ');
  });
  const uWondersBtn = makeUnifiedActionBtn('wonders', 'wonders', 'Wonders', 'Show World Wonders in build palette', () => {
    playCivSfx('select');
    setUnifiedTab('wonders');
  });
  const uTechBtn = makeUnifiedActionBtn('tech', 'wonders', 'Tech', 'Open 8-Era Industrial Tech Tree', () => {
    playCivSfx('select');
    toggleTechTree();
  });

  const buildGrid = document.createElement('div');
  buildGrid.className = 'civ-cmd-grid';

  const makeSplineBtn = (kind, label, tip) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-cmd-btn';
    btn.dataset.splineKind = kind;
    btn.title = tip;
    const nameEl = document.createElement('span');
    nameEl.className = 'civ-cmd-name';
    nameEl.textContent = label;
    const costEl = document.createElement('span');
    costEl.className = 'civ-cmd-cost';
    costEl.textContent = 'Free-Form';
    btn.append(nameEl, costEl);
    btn.addEventListener('click', () => {
      onToolClear?.();
      rtsController?.setPendingBuild?.(null);
      const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
      if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === kind && !curBridge) {
        splineBuildTool.disarm();
      } else {
        splineBuildTool?.arm?.(kind);
      }
      playCivSfx('select');
      update();
      onToolbarRefresh?.();
    });
    return btn;
  };
  const splineRoadBtn = makeSplineBtn('road', 'Spline Road', 'Draw smooth free-form curved roads (Shift for elevated bridge, Right-click/Esc to finish)');
  const splineRailBtn = makeSplineBtn('rail', 'Spline Rail', 'Draw smooth free-form curved railways (Shift for elevated viaduct, Right-click/Esc to finish)');
  buildGrid.append(splineRoadBtn, splineRailBtn);

  /** @type {Map<string, HTMLButtonElement>} */
  const buildBtns = new Map();
  const getBuildingTrainNames = (b) => {
    const ids = [];
    if (Array.isArray(b?.trainsUnits)) {
      for (let ti = 0; ti < b.trainsUnits.length; ti++) {
        if (b.trainsUnits[ti] && !ids.includes(b.trainsUnits[ti])) ids.push(b.trainsUnits[ti]);
      }
    }
    for (let ti = 0; ti < CIV_UNIT_TYPES.length; ti++) {
      const u = CIV_UNIT_TYPES[ti];
      if (u && u.trainBuilding === b?.id && !ids.includes(u.id)) ids.push(u.id);
    }
    return ids.map((uid) => UNIT_BY_ID[uid]?.name || uid);
  };

  const isBuildingDefWonder = (b) => Boolean(
    b?.isWonder || b?.category === 'wonder' || String(b?.id || '').startsWith('wonder_'),
  );

  const HUD_BUILDINGS = BUILDING_BY_ID.gatehouse
    ? CIV_BUILDINGS
    : [
        ...CIV_BUILDINGS,
        {
          id: 'gatehouse',
          name: 'Gatehouse',
          eraId: 'bronze',
          category: 'defense',
          cost: { wood: 45, stone: 40 },
          hp: 650,
          buildWork: 90,
          desc: 'Fortified defensive gatehouse that blocks enemy advances and fires garrisoned arrows.',
        },
      ];
  const HUD_BUILDING_BY_ID = Object.fromEntries(HUD_BUILDINGS.map((b) => [b.id, b]));
  extraBuildingById = HUD_BUILDING_BY_ID;

  for (let i = 0; i < HUD_BUILDINGS.length; i++) {
    const b = HUD_BUILDINGS[i];
    const isWonder = isBuildingDefWonder(b);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isWonder ? 'civ-cmd-btn is-wonder-btn' : 'civ-cmd-btn';
    btn.dataset.buildingId = b.id;
    if (isWonder) btn.dataset.wonder = 'true';
    const trains = getBuildingTrainNames(b);
    const trainsNote = trains.length ? ` • Trains: ${trains.join(', ')}` : '';
    const wonderNote = isWonder
      ? ` • 🏛️ Wonder${Number(b.wonderPoints) > 0 ? ` (+${b.wonderPoints} WP)` : ''}${b.wonderBonus ? `: ${b.wonderBonus}` : ''}`
      : '';
    btn.title = `${b.name}${wonderNote}${trainsNote} — ${b.desc}`;

    const headRow = document.createElement('span');
    headRow.className = 'civ-cmd-head';
    if (isWonder) {
      const wb = document.createElement('span');
      wb.className = 'civ-hud-badge is-wonder';
      wb.textContent = Number(b.wonderPoints) > 0 ? `🏛️ +${b.wonderPoints}` : '🏛️';
      headRow.appendChild(wb);
    }
    const nameEl = document.createElement('span');
    nameEl.className = 'civ-cmd-name';
    nameEl.textContent = b.name;
    headRow.appendChild(nameEl);

    const costEl = document.createElement('span');
    costEl.className = 'civ-cmd-cost';
    costEl.textContent = formatCostCompact(b.cost);
    // Campaign build tile: category tab + drawn icon on top (icon only
    // rendered visually inside the campaign split layout; see CSS).
    const campCat = campaignBuildCategoryFor(b);
    btn.dataset.campaignCategory = campCat;
    const iconEl = document.createElement('span');
    iconEl.className = 'civ-campaign-build-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.innerHTML = campaignBuildingIconSvg(campCat);
    btn.append(iconEl, headRow, costEl);
    btn.addEventListener('click', () => {
      startBuild(b.id);
    });
    buildGrid.appendChild(btn);
    buildBtns.set(b.id, btn);
  }
  // Campaign build grid is a fixed 4x3 tile layout: dim recessed empty
  // slots pad the era/tab building tiles out to twelve (a pool of 12 is
  // created here and update() shows only as many as the 4x3 grid needs,
  // based on the currently visible building buttons). The slots are
  // display:none outside campaign mode (see civRts.css), so the sandbox
  // build palette is unchanged.
  /** @type {HTMLElement[]} */
  const buildEmptySlots = [];
  for (let i = 0; i < 12; i++) {
    const slot = document.createElement('div');
    slot.className = 'civ-campaign-build-empty civ-build-empty-slot';
    slot.dataset.emptySlot = String(i);
    slot.setAttribute('aria-hidden', 'true');
    slot.hidden = true;
    buildGrid.appendChild(slot);
    buildEmptySlots.push(slot);
  }
  // Campaign bottom-right build menu: category tabs across the top. These
  // filter the same building buttons by campaignBuildCategoryFor(); the row
  // is only displayed in campaign mode (see CSS) and empty tabs are hidden
  // by update() whenever the active lists change.
  const campaignBuildTabs = document.createElement('div');
  campaignBuildTabs.className = 'civ-campaign-build-tabs';
  campaignBuildTabs.setAttribute('role', 'tablist');
  campaignBuildTabs.setAttribute('aria-label', 'Build categories');
  /** @type {Map<string, HTMLButtonElement>} */
  const campaignBuildTabBtns = new Map();
  function setCampaignBuildTab(tabId) {
    activeCampaignBuildTab = tabId;
    for (const [id, btn] of campaignBuildTabBtns.entries()) {
      const on = id === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    update();
  }
  for (let i = 0; i < CAMPAIGN_BUILD_TABS.length; i++) {
    const td = CAMPAIGN_BUILD_TABS[i];
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.role = 'tab';
    tb.className = td.id === activeCampaignBuildTab ? 'civ-campaign-build-tab is-active' : 'civ-campaign-build-tab';
    tb.dataset.campaignBuildTab = td.id;
    tb.setAttribute('aria-selected', td.id === activeCampaignBuildTab ? 'true' : 'false');
    tb.textContent = td.label;
    tb.addEventListener('click', () => {
      playCivSfx('select');
      setCampaignBuildTab(td.id);
    });
    campaignBuildTabs.appendChild(tb);
    campaignBuildTabBtns.set(td.id, tb);
  }

  buildSection.append(buildHeader, campaignBuildTabs, unifiedTabsBar, unifiedActionsRow, buildGrid);

  const selSection = document.createElement('div');
  selSection.className = 'civ-cmd-section civ-cmd-select';
  const selHeader = document.createElement('div');
  selHeader.className = 'civ-cmd-header';
  const selTitle = document.createElement('span');
  selTitle.textContent = 'Selection & Training';
  const quickHotbar = document.createElement('div');
  quickHotbar.className = 'civ-quick-hotbar';

  const allArmyBtn = document.createElement('button');
  allArmyBtn.type = 'button';
  allArmyBtn.className = 'civ-mini-btn civ-quick-btn';
  allArmyBtn.dataset.action = 'select-all-army';
  allArmyBtn.textContent = '⚔️ All Army';
  allArmyBtn.title = 'Select all living player military units';
  allArmyBtn.addEventListener('click', () => {
    const units = Array.isArray(currentGame?.state?.civUnits) ? currentGame.state.civUnits : [];
    const armyIds = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
      if (isMilitaryUnit(u)) armyIds.push(u.id);
    }
    if (armyIds.length === 0) return;
    rtsController?.selectUnits?.(armyIds);
    playCivSfx('select');
    lastSelSignature = '';
    update();
  });

  const idleVillBtn = document.createElement('button');
  idleVillBtn.type = 'button';
  idleVillBtn.className = 'civ-mini-btn civ-quick-btn';
  idleVillBtn.dataset.action = 'select-idle-villagers';
  idleVillBtn.textContent = '👷 Idle Villagers';
  idleVillBtn.title = 'Focus next idle villager (.)';
  idleVillBtn.addEventListener('click', () => {
    if (typeof rtsController?.focusNextIdleVillager === 'function') {
      rtsController.focusNextIdleVillager();
      playCivSfx('select');
      lastSelSignature = '';
      update();
      return;
    }
    const units = Array.isArray(currentGame?.state?.civUnits) ? currentGame.state.civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === PLAYER_FACTION_ID && u.typeId === 'villager' && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return;
    const target = idleVillagers[idleCycleIndex % idleVillagers.length];
    idleCycleIndex = (idleCycleIndex + 1) % idleVillagers.length;
    rtsController?.selectUnits?.([target.id]);
    focusCameraOnTile(currentGame, renderer, target.x, target.y);
    playCivSfx('select');
    lastSelSignature = '';
    update();
  });

  const cgStrip = document.createElement('div');
  cgStrip.className = 'civ-cg-strip';
  const cgButtons = new Map();

  function getControlGroupsStore(state, createIfMissing = false) {
    if (!state) return null;
    if (!state.civRts && createIfMissing) state.civRts = {};
    if (!state.civRts) return null;
    if (!state.civRts.controlGroups && createIfMissing) {
      state.civRts.controlGroups = {};
    }
    return state.civRts.controlGroups || null;
  }

  function assignControlGroup(groupNum) {
    const state = currentGame?.state;
    if (!state) return;
    const sel = rtsController?.getSelection?.();
    const ids = Array.isArray(sel?.selectedUnitIds) ? sel.selectedUnitIds : [];
    const units = Array.isArray(state.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    const cleanIds = ids.filter((id) => aliveSet.has(id));
    if (cleanIds.length === 0) return;
    const store = getControlGroupsStore(state, true);
    store[String(groupNum)] = cleanIds;
    playCivSfx('select');
    updateControlGroupStrip(state);
  }

  function recallControlGroup(groupNum) {
    const state = currentGame?.state;
    if (!state) return;
    const store = getControlGroupsStore(state, false);
    const rawIds = Array.isArray(store?.[String(groupNum)]) ? store[String(groupNum)] : [];
    const units = Array.isArray(state.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    const aliveIds = rawIds.filter((id) => aliveSet.has(id));
    if (store && aliveIds.length !== rawIds.length) {
      store[String(groupNum)] = aliveIds;
    }
    if (aliveIds.length === 0) return;
    rtsController?.selectUnits?.(aliveIds);
    playCivSfx('select');
    lastSelSignature = '';
    update();
  }

  function updateControlGroupStrip(state) {
    const store = getControlGroupsStore(state, false);
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    for (let g = 1; g <= 5; g++) {
      const entry = cgButtons.get(g);
      if (!entry) continue;
      const rawIds = Array.isArray(store?.[String(g)]) ? store[String(g)] : [];
      const count = rawIds.filter((id) => aliveSet.has(id)).length;
      entry.btn.textContent = count > 0 ? `${g}·${count}` : String(g);
      entry.btn.classList.toggle('has-units', count > 0);
      entry.btn.title = count > 0
        ? `Group ${g} (${count} units) — Click or press ${g} to select, Ctrl+${g} or + to assign`
        : `Group ${g} (empty) — Ctrl+Click or + to assign selected units`;
    }
  }

  for (let g = 1; g <= 5; g++) {
    const pill = document.createElement('div');
    pill.className = 'civ-cg-pill';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-mini-btn civ-cg-btn';
    btn.dataset.controlGroup = String(g);
    btn.textContent = String(g);
    btn.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey) assignControlGroup(g);
      else recallControlGroup(g);
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'civ-mini-btn civ-cg-add';
    addBtn.dataset.assignGroup = String(g);
    addBtn.textContent = '+';
    addBtn.title = `Assign selected units to Group ${g} (Ctrl+${g})`;
    addBtn.addEventListener('click', () => assignControlGroup(g));

    pill.append(btn, addBtn);
    cgStrip.appendChild(pill);
    cgButtons.set(g, { pill, btn, addBtn });
  }

  quickHotbar.append(cgStrip, allArmyBtn, idleVillBtn);
  selHeader.append(selTitle, quickHotbar);

  const selBody = document.createElement('div');
  selBody.className = 'civ-sel-body';
  selSection.append(selHeader, selBody);

  cmdbar.append(buildSection, selSection);

  // Campaign selection commands that need a destination tile (Move and
  // Set Gathering Point) arm a map-click catcher: the next click on the
  // world issues exactly the same civOrder / civSetRally call that the
  // RTS right-click handler in rtsSelectTool.js uses for those orders.
  const armCatcher = document.createElement('div');
  armCatcher.className = 'campaign-arm-catcher';
  armCatcher.hidden = true;

  // True only when this HUD armed attack-move through the RTS controller
  // (possible only when the controller itself holds the selection; an
  // externally-harvested campaign selection is armed through the catcher
  // alone, so clearing must never touch the controller in that case).
  let campaignAttackMoveControllerArmed = false;
  function clearControllerAttackMove() {
    if (!campaignAttackMoveControllerArmed) return;
    campaignAttackMoveControllerArmed = false;
    try {
      rtsController?.setAttackMoveArmed?.(false);
    } catch (_) {
      // HUD arming is best-effort; the catcher order below is authoritative.
    }
  }

  function disarmCampaignOrder() {
    const wasArmed = campaignArmedOrder;
    campaignArmedOrder = null;
    armCatcher.hidden = true;
    armCatcher.textContent = '';
    if (wasArmed?.kind === 'attack-move') clearControllerAttackMove();
    if (wasArmed) lastSelSignature = '';
  }

  function armCampaignOrder(order) {
    if (!order) return;
    campaignArmedOrder = order;
    armCatcher.hidden = false;
    armCatcher.textContent = order.kind === 'gather-point'
      ? 'Click the map to set the gathering point — right-click or Esc to cancel'
      : order.kind === 'attack-move'
        ? 'Click the map destination to attack-move — Esc to cancel'
        : 'Click the map destination — right-click or Esc to cancel';
    lastSelSignature = '';
    playCivSfx('select');
  }

  function campaignTileFromClient(clientX, clientY) {
    const canvasEl = renderer?.canvas;
    const rect = (canvasEl && typeof canvasEl.getBoundingClientRect === 'function')
      ? canvasEl.getBoundingClientRect()
      : armCatcher.getBoundingClientRect();
    if (!rect) return null;
    if (typeof renderer?.pickTile !== 'function') return null;
    const tile = renderer.pickTile(clientX - rect.left, clientY - rect.top);
    if (!tile || !Number.isFinite(tile.x) || !Number.isFinite(tile.y)) return null;
    return { x: tile.x, y: tile.y };
  }

  function issueCampaignCivOrder(unitIds, order) {
    if (!Array.isArray(unitIds) || unitIds.length === 0 || !order) return false;
    if (typeof currentGame?.civOrder === 'function') {
      currentGame.civOrder(unitIds.slice(), order);
    } else if (typeof currentGame?.dispatch === 'function') {
      currentGame.dispatch('civOrder', { unitIds: unitIds.slice(), ...order });
    } else {
      return false;
    }
    playCivSfx('order');
    lastSelSignature = '';
    return true;
  }

  armCatcher.addEventListener('click', (e) => {
    const armed = campaignArmedOrder;
    if (!armed) return;
    disarmCampaignOrder();
    const tile = campaignTileFromClient(e.clientX, e.clientY);
    if (!tile) return;
    if (armed.kind === 'gather-point' && armed.buildingId != null) {
      const bx = Math.round(tile.x);
      const by = Math.round(tile.y);
      if (typeof currentGame?.civSetRally === 'function') {
        currentGame.civSetRally(armed.buildingId, bx, by);
        playCivSfx('order');
      } else if (typeof currentGame?.dispatch === 'function') {
        currentGame.dispatch('civSetRally', { buildingId: armed.buildingId, x: bx, y: by });
        playCivSfx('order');
      }
      lastSelSignature = '';
    } else if (armed.kind === 'gather-point') {
      issueCampaignCivOrder(armed.unitIds, { type: 'gather', x: tile.x, y: tile.y });
    } else if (armed.kind === 'attack-move') {
      issueCampaignCivOrder(armed.unitIds, {
        type: 'attack_move',
        x: tile.x,
        y: tile.y,
        formation: rtsController?.getSelection?.()?.activeFormation || 'line',
      });
    } else {
      issueCampaignCivOrder(armed.unitIds, {
        type: 'move',
        x: tile.x,
        y: tile.y,
        formation: rtsController?.getSelection?.()?.activeFormation || 'line',
      });
    }
    update();
  });
  armCatcher.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const armed = campaignArmedOrder;
    // Attack-move is the controller's right-click order: a right-click on
    // the catcher issues it at that tile instead of merely cancelling.
    if (armed?.kind === 'attack-move') {
      disarmCampaignOrder();
      const tile = campaignTileFromClient(e.clientX, e.clientY);
      if (tile) {
        issueCampaignCivOrder(armed.unitIds, {
          type: 'attack_move',
          x: tile.x,
          y: tile.y,
          formation: rtsController?.getSelection?.()?.activeFormation || 'line',
        });
      }
      update();
      return;
    }
    disarmCampaignOrder();
  });

  // ---- 3. 8-Era Industrial Tech Tree Modal ----
  const techModal = document.createElement('div');
  techModal.className = 'civ-tech-modal';
  techModal.hidden = true;
  techModal.setAttribute('role', 'dialog');
  techModal.setAttribute('aria-modal', 'true');
  techModal.setAttribute('aria-label', 'Industrial Tech Tree');

  const techDialog = document.createElement('div');
  techDialog.className = 'civ-tech-dialog';

  const techHeader = document.createElement('div');
  techHeader.className = 'civ-tech-header';
  const techTitleWrap = document.createElement('div');
  techTitleWrap.className = 'civ-tech-title-wrap';
  const techTitle = document.createElement('h2');
  techTitle.className = 'civ-tech-title';
  techTitle.textContent = 'Research — Stone Age to Singularity';
  const techSubtitle = document.createElement('div');
  techSubtitle.className = 'civ-tech-subtitle';
  techTitleWrap.append(techTitle, techSubtitle);

  const techCloseBtn = document.createElement('button');
  techCloseBtn.type = 'button';
  techCloseBtn.className = 'civ-rts-btn';
  techCloseBtn.textContent = '✕ Close';
  techCloseBtn.addEventListener('click', () => closeTechTree());
  techHeader.append(techTitleWrap, techCloseBtn);

  const techBody = document.createElement('div');
  techBody.className = 'civ-tech-body';

  techDialog.append(techHeader, techBody);
  techModal.appendChild(techDialog);
  techModal.addEventListener('click', (e) => {
    if (e.target === techModal) closeTechTree();
  });

  // ---- 4. Diplomacy & Victory Modal ----
  const diploModal = document.createElement('div');
  diploModal.className = 'civ-diplo-modal';
  diploModal.hidden = true;
  diploModal.setAttribute('role', 'dialog');
  diploModal.setAttribute('aria-modal', 'true');
  diploModal.setAttribute('aria-label', 'Diplomacy and Victory');

  const diploDialog = document.createElement('div');
  diploDialog.className = 'civ-diplo-dialog';

  const diploHeader = document.createElement('div');
  diploHeader.className = 'civ-tech-header';
  const diploTitleWrap = document.createElement('div');
  diploTitleWrap.className = 'civ-tech-title-wrap';
  const diploTitle = document.createElement('h2');
  diploTitle.className = 'civ-tech-title';
  diploTitle.textContent = 'Diplomacy & Victory Paths';
  const diploSubtitle = document.createElement('div');
  diploSubtitle.className = 'civ-tech-subtitle';
  diploSubtitle.textContent = 'Manage rival treaties, trade pacts, and track the 5 paths to victory';
  diploTitleWrap.append(diploTitle, diploSubtitle);

  const diploCloseBtn = document.createElement('button');
  diploCloseBtn.type = 'button';
  diploCloseBtn.className = 'civ-rts-btn';
  diploCloseBtn.textContent = '✕ Close';
  diploCloseBtn.addEventListener('click', () => closeDiplomacy());
  diploHeader.append(diploTitleWrap, diploCloseBtn);

  const diploBody = document.createElement('div');
  diploBody.className = 'civ-diplo-body';

  diploDialog.append(diploHeader, diploBody);
  diploModal.appendChild(diploDialog);
  diploModal.addEventListener('click', (e) => {
    if (e.target === diploModal) closeDiplomacy();
  });

  // ---- 5. War Analytics & Battle Telemetry Modal ----
  const warStatsModal = document.createElement('div');
  warStatsModal.className = 'civ-war-modal';
  warStatsModal.hidden = true;
  warStatsModal.setAttribute('role', 'dialog');
  warStatsModal.setAttribute('aria-modal', 'true');
  warStatsModal.setAttribute('aria-label', 'War Analytics and Battle Telemetry');

  const warStatsDialog = document.createElement('div');
  warStatsDialog.className = 'civ-war-dialog';

  const warStatsHeader = document.createElement('div');
  warStatsHeader.className = 'civ-tech-header';
  const warStatsTitleWrap = document.createElement('div');
  warStatsTitleWrap.className = 'civ-tech-title-wrap';
  const warStatsTitle = document.createElement('h2');
  warStatsTitle.className = 'civ-tech-title';
  warStatsTitle.textContent = '📊 War Analytics & Battle Telemetry';
  const warStatsSubtitle = document.createElement('div');
  warStatsSubtitle.className = 'civ-tech-subtitle';
  warStatsSubtitle.textContent = 'Live per-faction combat metrics, logistics protection, and kills by unit class';
  warStatsTitleWrap.append(warStatsTitle, warStatsSubtitle);

  const warStatsCloseBtn = document.createElement('button');
  warStatsCloseBtn.type = 'button';
  warStatsCloseBtn.className = 'civ-rts-btn';
  warStatsCloseBtn.textContent = '✕ Close';
  warStatsCloseBtn.addEventListener('click', () => closeWarStats());
  warStatsHeader.append(warStatsTitleWrap, warStatsCloseBtn);

  const warStatsBody = document.createElement('div');
  warStatsBody.className = 'civ-war-body';

  warStatsDialog.append(warStatsHeader, warStatsBody);
  warStatsModal.appendChild(warStatsDialog);
  warStatsModal.addEventListener('click', (e) => {
    if (e.target === warStatsModal) closeWarStats();
  });

  // ---- 6. Skirmish Map Preset Picker Modal ----
  const skirmishModal = document.createElement('div');
  skirmishModal.className = 'civ-skirmish-modal';
  skirmishModal.hidden = true;
  skirmishModal.setAttribute('role', 'dialog');
  skirmishModal.setAttribute('aria-modal', 'true');
  skirmishModal.setAttribute('aria-label', 'Skirmish Map Presets');

  const skirmishDialog = document.createElement('div');
  skirmishDialog.className = 'civ-skirmish-dialog';

  const skirmishHeader = document.createElement('div');
  skirmishHeader.className = 'civ-tech-header';
  const skirmishTitleWrap = document.createElement('div');
  skirmishTitleWrap.className = 'civ-tech-title-wrap';
  const skirmishTitle = document.createElement('h2');
  skirmishTitle.className = 'civ-tech-title';
  skirmishTitle.textContent = '🗺️ Skirmish Map Presets';
  const skirmishSubtitle = document.createElement('div');
  skirmishSubtitle.className = 'civ-tech-subtitle';
  skirmishSubtitle.textContent = 'Select a tactical battlefield layout to generate and launch immediately';
  skirmishTitleWrap.append(skirmishTitle, skirmishSubtitle);

  const skirmishCloseBtn = document.createElement('button');
  skirmishCloseBtn.type = 'button';
  skirmishCloseBtn.className = 'civ-rts-btn';
  skirmishCloseBtn.textContent = '✕ Close';
  skirmishCloseBtn.addEventListener('click', () => closeSkirmish());
  skirmishHeader.append(skirmishTitleWrap, skirmishCloseBtn);

  const skirmishBody = document.createElement('div');
  skirmishBody.className = 'civ-skirmish-body';

  skirmishDialog.append(skirmishHeader, skirmishBody);
  skirmishModal.appendChild(skirmishDialog);
  skirmishModal.addEventListener('click', (e) => {
    if (e.target === skirmishModal) closeSkirmish();
  });

  // ---- 7. Objectives & Victory Progress Modal ----
  const objectivesModal = document.createElement('div');
  objectivesModal.className = 'civ-obj-modal';
  objectivesModal.hidden = true;
  objectivesModal.setAttribute('role', 'dialog');
  objectivesModal.setAttribute('aria-modal', 'true');
  objectivesModal.setAttribute('aria-label', 'Objectives and Victory Progress');

  const objectivesDialog = document.createElement('div');
  objectivesDialog.className = 'civ-obj-dialog';

  const objectivesHeader = document.createElement('div');
  objectivesHeader.className = 'civ-tech-header';
  const objectivesTitleWrap = document.createElement('div');
  objectivesTitleWrap.className = 'civ-tech-title-wrap';
  const objectivesTitle = document.createElement('h2');
  objectivesTitle.className = 'civ-tech-title';
  objectivesTitle.textContent = '🎯 Objectives & Victory Progress';
  const objectivesSubtitle = document.createElement('div');
  objectivesSubtitle.className = 'civ-tech-subtitle';
  objectivesSubtitle.textContent = 'Live scenario milestones and victory path progress';
  objectivesTitleWrap.append(objectivesTitle, objectivesSubtitle);

  const objectivesCloseBtn = document.createElement('button');
  objectivesCloseBtn.type = 'button';
  objectivesCloseBtn.className = 'civ-rts-btn';
  objectivesCloseBtn.textContent = '✕ Close';
  objectivesCloseBtn.addEventListener('click', () => closeObjectives());
  objectivesHeader.append(objectivesTitleWrap, objectivesCloseBtn);

  const objectivesBody = document.createElement('div');
  objectivesBody.className = 'civ-obj-body';

  objectivesDialog.append(objectivesHeader, objectivesBody);
  objectivesModal.appendChild(objectivesDialog);
  objectivesModal.addEventListener('click', (e) => {
    if (e.target === objectivesModal) closeObjectives();
  });

  // ---- 8. Victory Summary Modal ----
  const victorySummaryModal = document.createElement('div');
  victorySummaryModal.className = 'civ-summary-modal';
  victorySummaryModal.hidden = true;
  victorySummaryModal.setAttribute('role', 'dialog');
  victorySummaryModal.setAttribute('aria-modal', 'true');
  victorySummaryModal.setAttribute('aria-label', 'Victory Summary');

  const victorySummaryDialog = document.createElement('div');
  victorySummaryDialog.className = 'civ-summary-dialog';

  const victorySummaryHeader = document.createElement('div');
  victorySummaryHeader.className = 'civ-tech-header';
  const victorySummaryTitleWrap = document.createElement('div');
  victorySummaryTitleWrap.className = 'civ-tech-title-wrap';
  const victorySummaryTitle = document.createElement('h2');
  victorySummaryTitle.className = 'civ-tech-title';
  victorySummaryTitle.textContent = '🏆 Victory Summary';
  const victorySummarySubtitle = document.createElement('div');
  victorySummarySubtitle.className = 'civ-tech-subtitle';
  victorySummarySubtitle.textContent = 'Match outcome, duration, and per-faction battle performance';
  victorySummaryTitleWrap.append(victorySummaryTitle, victorySummarySubtitle);

  const victorySummaryCloseBtn = document.createElement('button');
  victorySummaryCloseBtn.type = 'button';
  victorySummaryCloseBtn.className = 'civ-rts-btn';
  victorySummaryCloseBtn.textContent = '✕ Close';
  victorySummaryCloseBtn.addEventListener('click', () => closeVictorySummary());
  victorySummaryHeader.append(victorySummaryTitleWrap, victorySummaryCloseBtn);

  const victorySummaryBody = document.createElement('div');
  victorySummaryBody.className = 'civ-summary-body';

  victorySummaryDialog.append(victorySummaryHeader, victorySummaryBody);
  victorySummaryModal.appendChild(victorySummaryDialog);
  victorySummaryModal.addEventListener('click', (e) => {
    if (e.target === victorySummaryModal) closeVictorySummary();
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (campaignArmedOrder) {
        e.preventDefault();
        e.stopPropagation();
        disarmCampaignOrder();
      } else if (isCivModelViewerOpen()) {
        e.preventDefault();
        e.stopPropagation();
        closeCivModelViewer();
      } else if (chronicleOpen) {
        e.preventDefault();
        e.stopPropagation();
        chronicleOpen = false;
        chroniclePopover.hidden = true;
      } else if (victorySummaryModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeVictorySummary();
      } else if (objectivesModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeObjectives();
      } else if (skirmishModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeSkirmish();
      } else if (warStatsModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeWarStats();
      } else if (diploModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeDiplomacy();
      } else if (techModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeTechTree();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  const hasNativeMinimap = typeof document !== 'undefined' && typeof document.getElementById === 'function' && Boolean(document.getElementById('minimap-wrap'));
  let minimapDock = null;
  let minimap = null;
  if (!hasNativeMinimap) {
    minimapDock = document.createElement('div');
    minimapDock.className = 'civ-minimap-dock';
    minimap = createCivMinimap(minimapDock, currentGame, renderer);
  }

  const chroniclePopover = document.createElement('div');
  chroniclePopover.className = 'civ-chronicle-popover';
  chroniclePopover.hidden = true;
  chroniclePopover.setAttribute('role', 'region');
  chroniclePopover.setAttribute('aria-label', 'Civilization Chronicle');

  const chronicleHead = document.createElement('div');
  chronicleHead.className = 'civ-chronicle-head';
  const chronicleTitle = document.createElement('span');
  chronicleTitle.textContent = '📜 Civilization Chronicle';
  const chronicleClose = document.createElement('button');
  chronicleClose.type = 'button';
  chronicleClose.className = 'civ-mini-btn';
  chronicleClose.textContent = '✕';
  chronicleClose.addEventListener('click', () => {
    chronicleOpen = false;
    chroniclePopover.hidden = true;
  });
  chronicleHead.append(chronicleTitle, chronicleClose);

  const chronicleList = document.createElement('div');
  chronicleList.className = 'civ-chronicle-list';
  chroniclePopover.append(chronicleHead, chronicleList);

  function readChronicleEntries(state) {
    const raw = state?.civRts?.chronicle ?? state?.civChronicle;
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!item) continue;
      if (typeof item === 'string') {
        out.push({ text: item, tick: null });
      } else if (typeof item === 'object') {
        const text = item.text || item.message || item.title || item.summary || '';
        if (text) out.push({ text: String(text), tick: Number.isFinite(item.tick) ? item.tick : null });
      }
    }
    return out;
  }

  function renderChroniclePopover(state) {
    const entries = readChronicleEntries(state);
    const latest = entries.length > 0 ? entries[entries.length - 1] : null;
    if (latest) {
      const shortTxt = latest.text.length > 34 ? latest.text.slice(0, 31) + '…' : latest.text;
      chronicleBtn.textContent = `📜 ${shortTxt}`;
      chronicleBtn.title = `Latest: ${latest.text} (Click to toggle Chronicle)`;
    } else {
      chronicleBtn.textContent = '📜 Chronicle';
      chronicleBtn.title = 'Toggle Civilization Chronicle Log';
    }

    if (!chronicleOpen) return;
    const sig = JSON.stringify(entries.slice(-15));
    if (sig === lastChronicleSignature) return;
    lastChronicleSignature = sig;

    chronicleList.replaceChildren();
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-chronicle-empty';
      empty.textContent = 'No chronicle events recorded yet.';
      chronicleList.appendChild(empty);
      return;
    }
    const recent = entries.slice(-15).reverse();
    for (let i = 0; i < recent.length; i++) {
      const e = recent[i];
      const row = document.createElement('div');
      row.className = 'civ-chronicle-row';
      row.textContent = e.tick != null ? `[T${e.tick}] ${e.text}` : e.text;
      chronicleList.appendChild(row);
    }
  }

  if (minimapDock) {
    root.append(topbar, chroniclePopover, minimapDock, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  } else {
    root.append(topbar, chroniclePopover, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  }
  if (container && typeof container.appendChild === 'function') {
    container.appendChild(root);
  }

  function openTechTree() {
    diploModalOpen = false;
    diploModal.hidden = true;
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
    techModalOpen = true;
    techModal.hidden = false;
    lastTechSignature = '';
    renderTechTree();
  }

  function closeTechTree() {
    techModalOpen = false;
    techModal.hidden = true;
  }

  function toggleTechTree() {
    if (techModalOpen) closeTechTree();
    else openTechTree();
  }

  function openDiplomacy() {
    techModalOpen = false;
    techModal.hidden = true;
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
    diploModalOpen = true;
    diploModal.hidden = false;
    lastDiploSignature = '';
    renderDiplomacyModal();
  }

  function closeDiplomacy() {
    diploModalOpen = false;
    diploModal.hidden = true;
  }

  function toggleDiplomacy() {
    if (diploModalOpen) closeDiplomacy();
    else openDiplomacy();
  }

  function openWarStats() {
    techModalOpen = false;
    techModal.hidden = true;
    diploModalOpen = false;
    diploModal.hidden = true;
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
    warStatsModalOpen = true;
    warStatsModal.hidden = false;
    lastWarStatsSignature = '';
    ensureWarStatsModule(() => {
      if (warStatsModalOpen) {
        lastWarStatsSignature = '';
        renderWarStatsModal();
      }
    });
    renderWarStatsModal();
  }

  function closeWarStats() {
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
  }

  function toggleWarStats() {
    if (warStatsModalOpen) closeWarStats();
    else openWarStats();
  }

  function renderSkirmishModal() {
    if (!skirmishModalOpen) return;
    const activePresetId = currentGame?.state?.civRts?.activePreset || currentGame?.state?.civRts?.activeSkirmishPreset || currentGame?.state?.skirmishPresetId || currentGame?.state?.settings?.skirmishPresetId || null;
    skirmishBody.replaceChildren();

    const grid = document.createElement('div');
    grid.className = 'civ-skirmish-grid';

    for (let i = 0; i < SKIRMISH_PRESETS.length; i++) {
      const preset = SKIRMISH_PRESETS[i];
      const isCurrent = activePresetId === preset.id;

      const card = document.createElement('div');
      card.className = `civ-skirmish-card${isCurrent ? ' is-active' : ''}`;
      card.dataset.presetId = preset.id;

      const top = document.createElement('div');
      top.className = 'civ-skirmish-card-top';
      const tag = document.createElement('span');
      tag.className = 'civ-skirmish-tag';
      tag.textContent = preset.tag;
      top.appendChild(tag);

      if (isCurrent) {
        const curBadge = document.createElement('span');
        curBadge.className = 'civ-hud-badge is-mounted';
        curBadge.textContent = 'Active';
        top.appendChild(curBadge);
      }

      const name = document.createElement('div');
      name.className = 'civ-skirmish-name';
      name.textContent = preset.name;

      const desc = document.createElement('div');
      desc.className = 'civ-skirmish-desc';
      desc.textContent = preset.desc;

      const factionRow = document.createElement('div');
      factionRow.className = 'civ-skirmish-factions';
      const factionIds = Array.isArray(preset.factions) && preset.factions.length > 0 ? preset.factions : [1, 2];
      for (let fi = 0; fi < factionIds.length; fi++) {
        const meta = getFactionBadgeMeta(factionIds[fi]);
        const fPill = document.createElement('span');
        fPill.className = 'civ-skirmish-faction-badge';
        fPill.style.borderColor = meta.color;
        fPill.style.color = meta.color;
        fPill.textContent = `${meta.badge} ${meta.name}`;
        factionRow.appendChild(fPill);
      }
      if (preset.teamsLabel) {
        const tHint = document.createElement('span');
        tHint.className = 'civ-skirmish-teams-hint';
        tHint.textContent = preset.teamsLabel;
        factionRow.appendChild(tHint);
      }

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'civ-rts-btn civ-btn-brass civ-skirmish-launch';
      launchBtn.dataset.launchPreset = preset.id;
      launchBtn.textContent = isCurrent ? '↻ Relaunch Map' : '🚀 Launch Preset';
      launchBtn.addEventListener('click', () => {
        if (!currentGame) return;
        if (typeof currentGame.dispatch === 'function') {
          currentGame.dispatch('civLoadSkirmishPreset', { presetId: preset.id });
        } else if (typeof currentGame.civLoadSkirmishPreset === 'function') {
          currentGame.civLoadSkirmishPreset({ presetId: preset.id });
        } else {
          return;
        }
        playCivSfx('select');
        closeSkirmish();
        lastSelSignature = '';
        lastTechSignature = '';
        lastDiploSignature = '';
        lastWarStatsSignature = '';
        minimap?.setGame?.(currentGame, renderer);
        update();
      });

      card.append(top, name, desc, factionRow, launchBtn);
      grid.appendChild(card);
    }

    skirmishBody.appendChild(grid);
  }

  function openSkirmish() {
    techModalOpen = false;
    techModal.hidden = true;
    diploModalOpen = false;
    diploModal.hidden = true;
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
    skirmishModalOpen = true;
    skirmishModal.hidden = false;
    renderSkirmishModal();
  }

  function closeSkirmish() {
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
  }

  function toggleSkirmish() {
    if (skirmishModalOpen) closeSkirmish();
    else openSkirmish();
  }

  function renderObjectivesModal() {
    if (!objectivesModalOpen) return;
    const state = currentGame?.state;
    const snap = readObjectivesSnapshot(state);
    const list = Array.isArray(snap?.objectives) ? snap.objectives : [];
    const sig = JSON.stringify(list);
    if (sig === lastObjectivesSignature) return;
    lastObjectivesSignature = sig;

    objectivesBody.replaceChildren();
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-war-empty';
      empty.textContent = 'No active scenario objectives yet.';
      objectivesBody.appendChild(empty);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'civ-obj-list';
    for (let i = 0; i < list.length; i++) {
      const obj = list[i];
      if (!obj) continue;
      const done = Boolean(obj.done || obj.completed);
      const pct = Math.max(0, Math.min(100, Math.round(Number(obj.pct ?? (obj.target > 0 ? ((Number(obj.progress) || 0) / obj.target) * 100 : (done ? 100 : 0))) || 0)));

      const row = document.createElement('div');
      row.className = `civ-obj-row${done ? ' is-done' : ''}`;

      const head = document.createElement('div');
      head.className = 'civ-obj-row-head';

      const check = document.createElement('span');
      check.className = 'civ-obj-check';
      check.textContent = done ? '☑' : '☐';

      const title = document.createElement('span');
      title.className = 'civ-obj-title';
      title.textContent = obj.title || obj.label || obj.id || `Objective ${i + 1}`;

      const metric = document.createElement('span');
      metric.className = 'civ-obj-metric';
      if (obj.target != null && obj.progress != null) {
        metric.textContent = `${obj.progress} / ${obj.target} (${pct}%)`;
      } else {
        metric.textContent = `${pct}%`;
      }

      head.append(check, title, metric);
      row.appendChild(head);

      if (obj.description || obj.desc) {
        const desc = document.createElement('div');
        desc.className = 'civ-obj-desc';
        desc.textContent = obj.description || obj.desc;
        row.appendChild(desc);
      }

      const bar = document.createElement('div');
      bar.className = 'civ-obj-bar';
      const fill = document.createElement('div');
      fill.className = 'civ-obj-bar-fill';
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      row.appendChild(bar);

      wrap.appendChild(row);
    }
    objectivesBody.appendChild(wrap);
  }

  function openObjectives() {
    techModalOpen = false;
    techModal.hidden = true;
    diploModalOpen = false;
    diploModal.hidden = true;
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
    objectivesModalOpen = true;
    objectivesModal.hidden = false;
    lastObjectivesSignature = '';
    ensureCivVictoryModule(() => {
      if (objectivesModalOpen) {
        lastObjectivesSignature = '';
        renderObjectivesModal();
      }
    });
    renderObjectivesModal();
  }

  function closeObjectives() {
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
  }

  function toggleObjectives() {
    if (objectivesModalOpen) closeObjectives();
    else openObjectives();
  }

  function renderVictorySummaryModal() {
    if (!victorySummaryModalOpen) return;
    const state = currentGame?.state;
    const sum = readVictorySummarySnapshot(state);
    const sig = JSON.stringify(sum);
    if (sig === lastVictorySummarySignature) return;
    lastVictorySummarySignature = sig;

    victorySummaryBody.replaceChildren();

    const banner = document.createElement('div');
    banner.className = `civ-summary-banner${sum.over ? ' is-over' : ''}`;

    const winnerRow = document.createElement('div');
    winnerRow.className = 'civ-summary-winner';
    const dot = document.createElement('span');
    dot.className = 'civ-war-dot';
    dot.style.background = sum.winnerColor || '#fde047';
    const winnerText = document.createElement('span');
    winnerText.textContent = sum.over
      ? `Winner: ${sum.winnerName || 'Unknown'}`
      : 'Match In Progress';
    winnerRow.append(dot, winnerText);

    const metaRow = document.createElement('div');
    metaRow.className = 'civ-summary-meta';
    const pathLabel = sum.victoryPath || sum.victoryType || (sum.over ? 'Victory' : 'Undecided');
    const durLabel = sum.durationLabel || sum.durationText || formatVictoryDuration(sum.tick, sum.durationSeconds);
    metaRow.textContent = `Path: ${String(pathLabel).toUpperCase()} • Duration: ${durLabel}`;

    banner.append(winnerRow, metaRow);
    if (sum.summary) {
      const note = document.createElement('div');
      note.className = 'civ-summary-note';
      note.textContent = sum.summary;
      banner.appendChild(note);
    }
    victorySummaryBody.appendChild(banner);

    const factions = Array.isArray(sum.factions) ? sum.factions : [];
    if (factions.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'civ-summary-grid';

      for (let i = 0; i < factions.length; i++) {
        const f = factions[i];
        if (!f) continue;
        const card = document.createElement('div');
        card.className = `civ-summary-card${sum.over && f.factionId === sum.winnerFactionId ? ' is-winner' : ''}`;

        const cardHead = document.createElement('div');
        cardHead.className = 'civ-war-card-head';
        const fDot = document.createElement('span');
        fDot.className = 'civ-war-dot';
        fDot.style.background = f.color || '#94a3b8';
        const fName = document.createElement('span');
        fName.className = 'civ-war-faction-name';
        fName.textContent = f.name || `Faction #${f.factionId}`;
        const fKd = document.createElement('span');
        fKd.className = 'civ-war-kd';
        const kdVal = f.kd != null ? f.kd : (Number(f.deaths) > 0 ? (Number(f.kills) / Number(f.deaths)).toFixed(2) : `${Number(f.kills) || 0}.00`);
        fKd.textContent = `K/D ${kdVal}`;
        cardHead.append(fDot, fName, fKd);

        const stats = document.createElement('div');
        stats.className = 'civ-war-stats-grid';
        const items = [
          ['Kills', String(Number(f.kills) || 0)],
          ['Deaths', String(Number(f.deaths) || 0)],
          ['Damage', String(Math.round(Number(f.damageDealt) || 0))],
          ['Heals', String(Math.round(Number(f.healingDone) || 0))],
          ['Interceptions', String(Number(f.interceptions ?? f.attritionBlocked) || 0)],
          ['Captures', String(Number(f.captures ?? f.buildingsCaptured) || 0)],
        ];
        for (let k = 0; k < items.length; k++) {
          const statEl = document.createElement('div');
          statEl.className = 'civ-war-stat';
          const lbl = document.createElement('span');
          lbl.className = 'civ-war-stat-lbl';
          lbl.textContent = items[k][0];
          const val = document.createElement('span');
          val.className = 'civ-war-stat-val';
          val.textContent = items[k][1];
          statEl.append(lbl, val);
          stats.appendChild(statEl);
        }

        card.append(cardHead, stats);
        grid.appendChild(card);
      }

      victorySummaryBody.appendChild(grid);
    }

    const footer = document.createElement('div');
    footer.className = 'civ-summary-footer';
    const newSkirmishBtn = document.createElement('button');
    newSkirmishBtn.type = 'button';
    newSkirmishBtn.className = 'civ-rts-btn civ-btn-era';
    newSkirmishBtn.dataset.action = 'new-skirmish';
    newSkirmishBtn.textContent = '🗺️ New Skirmish';
    newSkirmishBtn.addEventListener('click', () => {
      playCivSfx('select');
      closeVictorySummary();
      openSkirmish();
    });
    footer.appendChild(newSkirmishBtn);
    victorySummaryBody.appendChild(footer);
  }

  function openVictorySummary() {
    techModalOpen = false;
    techModal.hidden = true;
    diploModalOpen = false;
    diploModal.hidden = true;
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
    victorySummaryModalOpen = true;
    victorySummaryModal.hidden = false;
    lastVictorySummarySignature = '';
    ensureCivVictoryModule(() => {
      if (victorySummaryModalOpen) {
        lastVictorySummarySignature = '';
        renderVictorySummaryModal();
      }
    });
    renderVictorySummaryModal();
  }

  function closeVictorySummary() {
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
  }

  function toggleVictorySummary() {
    if (victorySummaryModalOpen) closeVictorySummary();
    else openVictorySummary();
  }

  /** Render Formation (Line/Wedge/Box) & Stance (Aggressive/Defensive/Stand Ground) controls. */
  function appendFormationAndStanceControls(parent, selectedUnits) {
    const milUnits = selectedUnits.filter((u) => isMilitaryUnit(u));
    if (milUnits.length === 0) return;

    const block = document.createElement('div');
    block.className = 'civ-stance-block';

    const activeFormation = rtsController?.activeFormation || 'line';
    const fRow = document.createElement('div');
    fRow.className = 'civ-stance-row';
    const fLbl = document.createElement('span');
    fLbl.className = 'civ-stance-label';
    fLbl.textContent = 'Formation';
    fRow.appendChild(fLbl);
    for (let i = 0; i < FORMATION_OPTIONS.length; i++) {
      const opt = FORMATION_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.formation = opt.id;
      b.classList.toggle('active', activeFormation === opt.id);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        rtsController?.setFormation?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof currentGame?.dispatch === 'function') {
          currentGame.dispatch('civSetFormation', { unitIds, formation: opt.id });
        } else if (typeof currentGame?.civSetFormation === 'function') {
          currentGame.civSetFormation(unitIds, opt.id);
        }
        playCivSfx('select');
        lastSelSignature = '';
        update();
      });
      fRow.appendChild(b);
    }

    const activeStance = milUnits[0]?.stance || 'aggressive';
    const sRow = document.createElement('div');
    sRow.className = 'civ-stance-row';
    const sLbl = document.createElement('span');
    sLbl.className = 'civ-stance-label';
    sLbl.textContent = 'Stance';
    sRow.appendChild(sLbl);
    for (let i = 0; i < STANCE_OPTIONS.length; i++) {
      const opt = STANCE_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.stance = opt.id;
      b.classList.toggle('active', activeStance === opt.id);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        rtsController?.setSelectedStance?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof currentGame?.dispatch === 'function') {
          currentGame.dispatch('civSetStance', { unitIds, stance: opt.id });
        } else if (typeof currentGame?.civSetStance === 'function') {
          currentGame.civSetStance(unitIds, opt.id);
        }
        playCivSfx('select');
        lastSelSignature = '';
        update();
      });
      sRow.appendChild(b);
    }

    block.append(fRow, sRow);
    parent.appendChild(block);
  }

  function makeCampaignCommandButton(actionId, label, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-campaign-cmd-btn';
    btn.dataset.campaignAction = actionId;
    btn.title = title;
    const ic = document.createElement('span');
    ic.className = 'campaign-cmd-icon';
    ic.setAttribute('aria-hidden', 'true');
    ic.innerHTML = campaignCommandIconSvg(actionId);
    const lb = document.createElement('span');
    lb.className = 'campaign-cmd-label';
    lb.textContent = label;
    btn.append(ic, lb);
    btn.addEventListener('click', onClick);
    return btn;
  }

  /**
   * Campaign bottom-centre selection header for selected units: title,
   * portrait tiles, "Task: ..." line and the command buttons. Every button
   * is wired to the same order functions the RTS selection controls use
   * (`currentGame.civOrder(...)` for move/gather/build/return_home, and
   * `civSetRally` for a building gathering point) — buttons whose target
   * does not exist right now are disabled with an explanatory tooltip
   * rather than faked. Only rendered in campaign mode.
   */
  function appendCampaignUnitSelectionHeader(parent, selectedUnits, state, faction) {
    if (!Array.isArray(selectedUnits) || selectedUnits.length === 0) return;
    const isSingleSel = selectedUnits.length === 1;
    const wrap = document.createElement('div');
    wrap.className = `campaign-sel-unit-head ${isSingleSel ? 'campaign-sel-single' : 'campaign-sel-multi'}`;

    const allVillagers = selectedUnits.every((u) => u.typeId === 'villager' || u.typeId === 'citizen');
    const firstUnit = selectedUnits[0];
    const firstDef = UNIT_BY_ID[firstUnit?.typeId];
    const firstDefName = firstDef?.name || String(firstUnit?.typeId || '?');

    // --- Reference selection-card derivations (from the unit's actual
    // task/tool/target/cargo fields; nothing is invented beyond the
    // villager default role below) ---
    const targetResourceFor = (u) => {
      if (!u || u.targetResourceId == null || !Array.isArray(state?.civResources)) return null;
      return state.civResources.find((r) => r && r.id === u.targetResourceId) || null;
    };
    const cargoTypeKeyFor = (u) => {
      if (!u) return null;
      if (u.carryType) return String(u.carryType).toLowerCase();
      const res = targetResourceFor(u);
      if (res?.type) return String(res.type).toLowerCase();
      if (u.action === 'forage') return 'food';
      if (u.action === 'chop') return 'wood';
      if (u.action === 'mine') return 'stone';
      return null;
    };
    const cargoLabelFor = (typeKey, res) => {
      if (res?.kind === 'carcass') return 'Food';
      switch (typeKey) {
        case 'food': case 'berry': case 'berries': return 'Berries';
        case 'wood': return 'Wood';
        case 'stone': return 'Stone';
        case 'gold': return 'Gold';
        case 'iron': return 'Iron';
        case 'oil': return 'Oil';
        default: return typeKey ? capitalize(typeKey) : 'Resources';
      }
    };
    const cargoIconFor = (typeKey) => {
      if (typeKey === 'food' || typeKey === 'berry' || typeKey === 'berries') return '🫐';
      return (typeKey && RES_ICON_BY_ID[typeKey]) || '🎒';
    };
    const sourceNameFor = (typeKey, res) => {
      if (res?.kind === 'carcass') return 'Deer Carcass';
      switch (typeKey || res?.type) {
        case 'food': return 'Berry Bush';
        case 'wood': return 'Wood';
        case 'stone': return 'Stone';
        case 'gold': return 'Gold Ore';
        case 'iron': return 'Iron Ore';
        case 'oil': return 'Oil';
        default: return typeKey ? capitalize(String(typeKey)) : 'Resource';
      }
    };
    const roleForUnit = (u, uDef) => {
      if (!u) return '';
      const explicit = u.job || u.task || u.profession;
      if (typeof explicit === 'string' && explicit.trim()) return capitalize(explicit.trim());
      const res = targetResourceFor(u);
      const tk = cargoTypeKeyFor(u);
      const explicitCarry = u.carryType ? String(u.carryType).toLowerCase() : null;
      if (u.targetDeerId != null || u.action === 'hunt') return 'Hunter';
      if (u.action === 'forage') return 'Forager';
      if (u.action === 'chop') return 'Woodcutter';
      if (u.action === 'mine') return 'Miner';
      // Explicit carried cargo outranks a (possibly stale) target node.
      if (explicitCarry === 'food' || explicitCarry === 'berry' || explicitCarry === 'berries') return 'Forager';
      if (explicitCarry === 'wood') return 'Woodcutter';
      if (explicitCarry === 'stone' || explicitCarry === 'gold' || explicitCarry === 'iron') return 'Miner';
      if (res?.kind === 'carcass' || (res && res.type === 'food')) return 'Forager';
      if (res?.type === 'wood') return 'Woodcutter';
      if (res?.type === 'stone' || res?.type === 'gold' || res?.type === 'iron') return 'Miner';
      if (u.action === 'build' || u.targetBuildingId != null) return 'Builder';
      if (tk === 'food' || tk === 'berry' || tk === 'berries') return 'Forager';
      if (tk === null && u.carryAmt > 0) return 'Forager';
      // Stone Age villagers default to foraging in the reference screens.
      if (u.typeId === 'villager' || u.typeId === 'citizen' || u.role === 'civilian' || uDef?.role === 'civilian') return 'Forager';
      return '';
    };
    const taskTextForUnit = (u) => {
      if (!u) return 'Idle';
      const res = targetResourceFor(u);
      const tk = cargoTypeKeyFor(u);
      if (u.targetDeerId != null || u.action === 'hunt') return 'Hunting (Deer)';
      if (u.action === 'haul') return `Hauling (${cargoLabelFor(tk, res)})`;
      if (res) return `Gathering (${sourceNameFor(tk, res)})`;
      if (u.action === 'forage') return 'Gathering (Berry Bush)';
      if (u.action === 'chop') return 'Gathering (Wood)';
      if (u.action === 'mine') return `Gathering (${sourceNameFor(tk, null)})`;
      if (u.targetBuildingId != null || u.action === 'build') {
        const bld = Array.isArray(state?.civBuildings)
          ? state.civBuildings.find((b) => b && b.id === u.targetBuildingId) || null
          : null;
        const bName = bld ? (BUILDING_BY_ID[bld.typeId]?.name || bld.typeId) : null;
        return bName ? `Building (${bName})` : 'Building';
      }
      if (Number(u.carryAmt) > 0 && u.action !== 'walk') {
        return `Hauling (${cargoLabelFor(tk, res)})`;
      }
      return formatUnitAction(u);
    };
    const title = document.createElement('div');
    title.className = 'campaign-sel-title campaign-sel-name';
    // Single selection: the unit NAME in caps plus its role from its
    // current task/tool (e.g. "VILLAGER (Forager)"); a group keeps the
    // team/count summary plus compact type breakdown.
    const singleRole = isSingleSel ? roleForUnit(firstUnit, firstDef) : '';
    let multiSummary = '';
    if (!isSingleSel) {
      const counts = new Map();
      for (let i = 0; i < selectedUnits.length; i++) {
        const su = selectedUnits[i];
        counts.set(su.typeId, (counts.get(su.typeId) || 0) + 1);
      }
      multiSummary = Array.from(counts.entries())
        .map(([tid, cnt]) => `${cnt}× ${UNIT_BY_ID[tid]?.name || tid}`)
        .join(', ');
    }
    const baseMultiTitle = allVillagers
      ? `Forager Team · ${selectedUnits.length}`
      : `Selected: ${selectedUnits.length} unit${selectedUnits.length === 1 ? '' : 's'}`;
    title.textContent = isSingleSel
      ? `${firstDefName.toUpperCase()}${singleRole ? ` (${singleRole})` : ''}`
      : baseMultiTitle;
    if (!isSingleSel && multiSummary) {
      const subSpan = document.createElement('span');
      subSpan.className = 'campaign-sel-breakdown';
      subSpan.textContent = ` · ${multiSummary}`;
      title.appendChild(subSpan);
    }
    title.title = isSingleSel
      ? `${firstDefName} #${firstUnit.id}`
      : `${baseMultiTitle}: ${multiSummary} — Right-click: Move/Gather/Attack · A: Attack-Move · S: Stop · Ctrl+1..9: Group`;
    wrap.appendChild(title);

    // Portrait tiles: illustrated unit sprite inside a framed badge.
    const portraits = document.createElement('div');
    portraits.className = 'campaign-sel-portraits';
    const shown = selectedUnits.slice(0, 14);
    const factionEraIdx = Number(faction?.eraIndex) || 0;
    for (let i = 0; i < shown.length; i++) {
      const u = shown[i];
      const uDef = UNIT_BY_ID[u.typeId];
      const defName = uDef?.name || String(u.typeId || '?');
      const uFaction = (Array.isArray(state?.civFactions) ? state.civFactions : []).find((f) => f && f.id === u.factionId) || null;
      const color = uFaction?.color || getFactionBadgeMeta(u.factionId).color;
      const uEra = Number.isFinite(Number(uFaction?.eraIndex)) ? Number(uFaction.eraIndex) : factionEraIdx;
      const maxHp = Number(u.maxHp ?? uDef?.hp) || 0;
      const curHp = maxHp > 0 ? Math.max(0, Math.round(Number(u.hp ?? maxHp))) : 0;
      const tile = document.createElement('div');
      tile.className = 'campaign-unit-portrait campaign-sel-portrait-square';
      tile.style.borderColor = color;
      tile.dataset.unitType = u.typeId;
      const tipText = `${defName} #${u.id}${maxHp > 0 ? ` — HP ${curHp}/${maxHp}` : ''}`;
      tile.title = tipText;
      tile.setAttribute('aria-label', tipText);
      appendIllustratedUnitIcon(tile, u.typeId, defName, uEra, color);
      if (!isSingleSel && maxHp > 0) {
        const pip = document.createElement('span');
        pip.className = 'campaign-portrait-hp';
        const pipFill = document.createElement('span');
        pipFill.className = 'campaign-portrait-hp-fill';
        pipFill.style.width = `${Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100)).toFixed(0)}%`;
        pip.appendChild(pipFill);
        tile.appendChild(pip);
      }
      portraits.appendChild(tile);
    }
    if (selectedUnits.length > shown.length) {
      const more = document.createElement('div');
      more.className = 'campaign-unit-portrait campaign-unit-portrait-more';
      more.title = `${selectedUnits.length - shown.length} more selected`;
      more.textContent = `+${selectedUnits.length - shown.length}`;
      portraits.appendChild(more);
    }
    wrap.appendChild(portraits);

    // Single-unit detail lines (campaign bottom-bar selection card):
    // the green HP bar sits under the square portrait, the info column
    // carries a red-heart "cur/max" line, the carried-inventory line when
    // the unit actually carries something, and an attack/armor/range
    // stats row. Group selections keep just title/portraits/task.
    if (isSingleSel && firstUnit) {
      const maxHpSel = Number(firstUnit.maxHp ?? firstDef?.hp) || 0;
      if (maxHpSel > 0) {
        const curHpSel = Math.max(0, Math.round(Number(firstUnit.hp ?? maxHpSel)));
        const hpBarSel = document.createElement('div');
        hpBarSel.className = 'civ-hp-bar campaign-sel-hp-bar';
        const hpFillSel = document.createElement('div');
        hpFillSel.className = 'civ-hp-fill';
        hpFillSel.style.width = `${Math.max(0, Math.min(100, (curHpSel / Math.max(1, maxHpSel)) * 100)).toFixed(1)}%`;
        hpBarSel.appendChild(hpFillSel);
        portraits.appendChild(hpBarSel);
        const hpRow = document.createElement('div');
        hpRow.className = 'campaign-sel-hp-row';
        const hpHeartSel = document.createElement('span');
        hpHeartSel.className = 'campaign-sel-hp-heart';
        hpHeartSel.textContent = '❤';
        const hpTextSel = document.createElement('span');
        hpTextSel.className = 'campaign-sel-hp-text';
        hpTextSel.textContent = `${curHpSel}/${maxHpSel}`;
        hpRow.append(hpHeartSel, hpTextSel);
        wrap.appendChild(hpRow);
      }

      const carryAmtSel = Math.floor(Number(firstUnit.carryAmt) || 0);
      const carryTypeSel = cargoTypeKeyFor(firstUnit);
      if (carryAmtSel > 0 || firstUnit.carryType || carryTypeSel) {
        const carryCapSel = Number(firstUnit.carryCap ?? firstDef?.carryCap) || 10;
        const invLine = document.createElement('div');
        invLine.className = 'campaign-sel-inventory';
        invLine.textContent = `${cargoIconFor(carryTypeSel)} ${carryAmtSel}/${carryCapSel} ${cargoLabelFor(carryTypeSel, targetResourceFor(firstUnit))}`;
        wrap.appendChild(invLine);
      }

      const atkSel = Number(firstUnit.attack ?? firstDef?.attack);
      const armSel = Number(firstUnit.armor ?? firstDef?.armor);
      const rngSel = Number(firstUnit.range ?? firstDef?.range);
      if (Number.isFinite(atkSel) || Number.isFinite(armSel) || Number.isFinite(rngSel)) {
        const fmtStat = (/** @type {number} */ v) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—');
        const statsLine = document.createElement('div');
        statsLine.className = 'campaign-sel-stats';
        statsLine.title = 'Attack / Armor / Range';
        statsLine.textContent = `⚔ ${fmtStat(atkSel)} · 🛡 ${fmtStat(armSel)} · ➶ ${fmtStat(rngSel)}`;
        wrap.appendChild(statsLine);
      }
    }

    const taskLine = document.createElement('div');
    taskLine.className = 'campaign-sel-task';
    taskLine.textContent = `Task: ${taskTextForUnit(selectedUnits[0])}`;
    wrap.appendChild(taskLine);

    const hasOrderHandler = typeof currentGame?.civOrder === 'function' || typeof currentGame?.dispatch === 'function';
    if (hasOrderHandler) {
      const ids = selectedUnits.map((u) => u.id).filter((id) => Number.isFinite(Number(id)));
      const anchor = selectedUnits[0];
      const playerFid = faction?.id ?? PLAYER_FACTION_ID;
      const distTo = (x, y) => Math.hypot((Number(x) || 0) - (Number(anchor?.x) || 0), (Number(y) || 0) - (Number(anchor?.y) || 0));

      // Nearest live resource node to the first selected unit (same
      // search the right-click gather order performs around the click).
      let nearestRes = null;
      let nearestResDist = Infinity;
      const resList = Array.isArray(state?.civResources) ? state.civResources : [];
      for (let i = 0; i < resList.length; i++) {
        const r = resList[i];
        if (!r || (Number.isFinite(r.amount) && r.amount <= 0)) continue;
        const d = distTo(r.x, r.y);
        if (d < nearestResDist) { nearestResDist = d; nearestRes = r; }
      }

      // Reference 4x2 command grid targets, all computed from live state:
      // the nearest damaged own building (Repair), and the nearest own
      // drop-off for the carried cargo type (Deposit). Buttons whose
      // target does not exist right now stay disabled with a tooltip.
      const bldList = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      const buildingCentre = (b) => ({
        x: (Number(b?.x) || 0) + ((Number(b?.w) || 2) * 0.5),
        y: (Number(b?.y) || 0) + ((Number(b?.h) || 2) * 0.5),
      });
      let nearestDamaged = null;
      let nearestDamagedDist = Infinity;
      for (let i = 0; i < bldList.length; i++) {
        const b = bldList[i];
        if (!b || b.factionId !== playerFid || !b.completed || (b.hp !== undefined && b.hp <= 0)) continue;
        const bMaxHp = Number(b.maxHp ?? BUILDING_BY_ID[b.typeId]?.hp) || 0;
        if (!(bMaxHp > 0) || !(Number(b.hp ?? bMaxHp) < bMaxHp)) continue;
        const c = buildingCentre(b);
        const d = distTo(c.x, c.y);
        if (d < nearestDamagedDist) { nearestDamagedDist = d; nearestDamaged = b; }
      }
      const cargoCarrier = selectedUnits.find((u) => (Number(u?.carryAmt) > 0) || u?.carryType) || anchor;
      const cargoTypeForDeposit = cargoTypeKeyFor(cargoCarrier);
      const hasCargo = selectedUnits.some((u) => (Number(u?.carryAmt) > 0) || !!u?.carryType);
      let nearestDropoff = null;
      {
        let bestTier = Infinity;
        let bestDist = Infinity;
        for (let i = 0; i < bldList.length; i++) {
          const b = bldList[i];
          if (!b || b.factionId !== playerFid || !b.completed || (b.hp !== undefined && b.hp <= 0)) continue;
          const drops = BUILDING_BY_ID[b.typeId]?.dropoffResources;
          const accepts = Array.isArray(drops)
            ? (cargoTypeForDeposit && (drops.includes(cargoTypeForDeposit) || drops.includes('all'))
              ? 0
              : drops.length > 0 ? 1 : 2)
            : 2;
          const c = buildingCentre(b);
          const d = distTo(c.x, c.y);
          if (accepts < bestTier || (accepts === bestTier && d < bestDist)) {
            bestTier = accepts;
            bestDist = d;
            nearestDropoff = b;
          }
        }
      }
      const dropoffCentre = nearestDropoff ? buildingCentre(nearestDropoff) : null;
      const dropoffName = nearestDropoff
        ? (BUILDING_BY_ID[nearestDropoff.typeId]?.name || nearestDropoff.typeId)
        : null;

      const cmdRow = document.createElement('div');
      cmdRow.className = 'campaign-sel-commands campaign-cmd-grid';

      // Row 1: Move, Stop, Attack, Repair.
      cmdRow.appendChild(makeCampaignCommandButton('move', 'Move', 'Move — then click a destination on the map', () => {
        armCampaignOrder({ kind: 'move', unitIds: ids.slice() });
      }));

      cmdRow.appendChild(makeCampaignCommandButton('stop', 'Stop', 'Stop — halt and stand idle', () => {
        if (issueCampaignCivOrder(ids, { type: 'stop' })) update();
      }));

      // Attack arms an attack-move: through the RTS controller when the
      // controller itself holds this selection (its right-click then
      // issues the order), and always through the map-click catcher so
      // externally-set campaign selections work the same way.
      const attackBtn = makeCampaignCommandButton(
        'attack',
        'Attack',
        'Attack-Move — then click a destination on the map',
        () => {
          const ctrlIds = Array.isArray(rtsController?.getSelection?.()?.selectedUnitIds)
            ? rtsController.getSelection().selectedUnitIds
            : [];
          const ctrlHoldsSel = ids.length > 0 && ids.every((id) => ctrlIds.includes(id));
          if (ctrlHoldsSel && typeof rtsController?.setAttackMoveArmed === 'function') {
            try {
              campaignAttackMoveControllerArmed = Boolean(rtsController.setAttackMoveArmed(true));
            } catch (_) {
              campaignAttackMoveControllerArmed = false;
            }
          }
          armCampaignOrder({ kind: 'attack-move', unitIds: ids.slice() });
          update();
        },
      );
      attackBtn.classList.toggle(
        'active',
        campaignArmedOrder?.kind === 'attack-move' || Boolean(rtsController?.getSelection?.()?.attackMoveArmed),
      );
      cmdRow.appendChild(attackBtn);

      // Repair: enabled only when a damaged own building exists; sends
      // the selected villagers to it with the build order (the existing
      // order a villager uses to work on a friendly building).
      const repairBtn = makeCampaignCommandButton(
        'repair',
        'Repair',
        nearestDamaged
          ? `Repair the nearest damaged ${BUILDING_BY_ID[nearestDamaged.typeId]?.name || nearestDamaged.typeId}`
          : 'Repair — no damaged own building',
        () => {
          if (!nearestDamaged) return;
          if (issueCampaignCivOrder(ids, { type: 'build', buildingId: nearestDamaged.id })) update();
        },
      );
      repairBtn.disabled = !nearestDamaged;
      cmdRow.appendChild(repairBtn);

      // Row 2: Economic, Military, Gather, Deposit. Economic/Military
      // open the build menu tab of that kind (workshops / defense — the
      // same tab handler the build-menu category tabs use).
      cmdRow.appendChild(makeCampaignCommandButton('build-economic', 'Economic', 'Economic — show Workshops in the build menu', () => {
        setCampaignBuildTab('workshops');
      }));
      cmdRow.appendChild(makeCampaignCommandButton('build-military', 'Military', 'Military — show Defense in the build menu', () => {
        setCampaignBuildTab('defense');
      }));

      const gatherBtn = makeCampaignCommandButton(
        'gather',
        'Gather',
        nearestRes ? `Gather the nearest ${nearestRes.type || nearestRes.resourceType || 'resource'} node` : 'No resource node found to gather',
        () => {
          if (!nearestRes) return;
          if (issueCampaignCivOrder(ids, { type: 'gather', resourceId: nearestRes.id })) update();
        },
      );
      gatherBtn.disabled = !nearestRes;
      cmdRow.appendChild(gatherBtn);

      // Deposit returns the carried cargo to the nearest own drop-off
      // that accepts it (civOrder return_home aimed at that building).
      const depositBtn = makeCampaignCommandButton(
        'deposit',
        'Deposit',
        !hasCargo
          ? 'Deposit — no cargo to return'
          : dropoffCentre
            ? `Deposit cargo at the nearest drop-off (${dropoffName})`
            : 'Deposit — no drop-off building found',
        () => {
          if (!hasCargo || !dropoffCentre) return;
          if (issueCampaignCivOrder(ids, { type: 'return_home', x: dropoffCentre.x, y: dropoffCentre.y })) update();
        },
      );
      depositBtn.disabled = !hasCargo || !dropoffCentre;
      cmdRow.appendChild(depositBtn);

      // Unload only exists for a selected transport ship: reuse the
      // inspector's disembark dispatch (civDisembarkTransport). Villagers
      // and land units get exactly the eight reference commands above.
      if (isSingleSel && firstUnit?.typeId === 'transport_ship') {
        const passengerCount = Array.isArray(firstUnit.passengers)
          ? firstUnit.passengers.length
          : (Number(firstUnit.passengerCount) || 0);
        const unloadBtn = makeCampaignCommandButton(
          'unload',
          'Unload',
          passengerCount > 0 ? 'Unload all passengers onto nearby shore' : 'No passengers to unload',
          () => {
            if (typeof currentGame?.dispatch === 'function') {
              currentGame.dispatch('civDisembarkTransport', { transportId: firstUnit.id, x: firstUnit.x, y: firstUnit.y });
            } else if (typeof currentGame?.civDisembarkTransport === 'function') {
              currentGame.civDisembarkTransport({ transportId: firstUnit.id, x: firstUnit.x, y: firstUnit.y });
            } else {
              return;
            }
            playCivSfx('order');
            lastSelSignature = '';
            update();
          },
        );
        unloadBtn.disabled = passengerCount <= 0;
        cmdRow.appendChild(unloadBtn);
      }

      wrap.appendChild(cmdRow);
    }

    parent.appendChild(wrap);
  }

  const TREE_SPECIES_NAMES = {
    oak: 'Oak Grove',
    pine: 'Pine Stand',
    birch: 'Birch Woodland',
    mixed: 'Mixed Timber Grove',
  };
  const TREE_STAGE_TAGS = ['Stump', 'Sparse', 'Thinned', 'Lush'];

  function treeThumbSvg(species, stage) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', '44');
    svg.setAttribute('height', '44');
    const mk = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
      svg.appendChild(el);
    };
    mk('ellipse', { cx: 26, cy: 41, rx: 15, ry: 4, fill: 'rgba(30,20,10,0.35)' });
    if (stage <= 0) {
      mk('ellipse', { cx: 24, cy: 37, rx: 8, ry: 4, fill: '#7a5632', stroke: '#2e1c0d', 'stroke-width': 1.4 });
      mk('ellipse', { cx: 24, cy: 35, rx: 6, ry: 2.6, fill: '#c9a46c', stroke: '#2e1c0d', 'stroke-width': 1 });
      return svg;
    }
    mk('rect', { x: 21.5, y: 28, width: 5, height: 11, rx: 1.5, fill: '#6b4a2b', stroke: '#2e1c0d', 'stroke-width': 1.2 });
    const col = species === 'pine' ? '#3f6b46' : species === 'birch' ? '#9db45a' : species === 'mixed' ? '#5f8a4a' : '#4f8a3c';
    const r = 6 + stage * 2.2;
    if (species === 'pine') {
      mk('polygon', { points: '24,4 ' + (24 + r + 2) + ',32 ' + (24 - r - 2) + ',32', fill: col, stroke: '#2e1c0d', 'stroke-width': 1.3 });
    } else {
      mk('circle', { cx: 24, cy: 22, r: r, fill: col, stroke: '#2e1c0d', 'stroke-width': 1.3 });
      mk('circle', { cx: 21, cy: 19, r: r * 0.45, fill: 'rgba(255,255,220,0.25)' });
    }
    return svg;
  }

  function nearestPlayerVillager(state, tx, ty) {
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== PLAYER_FACTION_ID || u.typeId !== 'villager' || u.action === 'dead') continue;
      const d = Math.hypot(u.x - tx, u.y - ty) + (u.action === 'idle' ? 0 : 1000);
      if (d < bestScore) { bestScore = d; best = u; }
    }
    return best;
  }

  function renderTreeInspector(grove, state) {
    const card = document.createElement('div');
    card.className = 'civ-tree-card';
    const thumb = document.createElement('div');
    thumb.className = 'civ-tree-thumb';
    thumb.appendChild(treeThumbSvg(grove.species, grove.stage));
    const info = document.createElement('div');
    info.className = 'civ-tree-info';
    const titleRow = document.createElement('div');
    titleRow.className = 'civ-tree-title-row';
    const title = document.createElement('div');
    title.className = 'civ-tree-title';
    title.textContent = grove.stage === 0 ? 'Felled Tree Stump' : (TREE_SPECIES_NAMES[grove.species] || 'Timber Grove');
    const tag = document.createElement('span');
    tag.className = 'civ-tree-tag stage-' + grove.stage;
    tag.textContent = TREE_STAGE_TAGS[Math.max(0, Math.min(3, grove.stage))];
    titleRow.append(title, tag);
    const wood = document.createElement('div');
    wood.className = 'civ-tree-wood';
    const ic = hudIcon('wood');
    if (ic) { ic.classList.add('civ-tree-wood-ico'); wood.appendChild(ic); }
    const txt = document.createElement('span');
    txt.textContent = Math.ceil(grove.amount) + ' / ' + grove.maxAmount + ' Wood';
    wood.appendChild(txt);
    const bar = document.createElement('div');
    bar.className = 'civ-tree-bar';
    const fill = document.createElement('div');
    fill.className = 'civ-tree-bar-fill';
    const frac = grove.maxAmount > 0 ? Math.max(0, Math.min(1, grove.amount / grove.maxAmount)) : 0;
    fill.style.width = Math.round(frac * 100) + '%';
    bar.appendChild(fill);
    const hint = document.createElement('div');
    hint.className = 'civ-sel-hint civ-tree-hint';
    hint.textContent = grove.amount > 0
      ? 'Right-click any forest tree with Villagers to harvest'
      : 'Nothing left to harvest here.';
    const actions = document.createElement('div');
    actions.className = 'civ-tree-actions';
    if (grove.amount > 0) {
      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'civ-mini-btn civ-tree-send';
      send.dataset.action = 'send-villager-tree';
      send.textContent = 'Send Nearest Villager';
      send.title = 'Order the nearest idle villager to chop this grove';
      send.addEventListener('click', () => {
        const st = currentGame?.state;
        const v = nearestPlayerVillager(st, grove.tx, grove.ty);
        if (!v) return;
        currentGame?.civOrder?.([v.id], { type: 'gather', treeTileX: grove.tx, treeTileY: grove.ty });
        playCivSfx('order', { orderType: 'gather' });
        lastSelSignature = '';
      });
      actions.appendChild(send);
    }
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'civ-mini-btn civ-tree-clear';
    clear.dataset.action = 'deselect-tree';
    clear.textContent = 'Deselect';
    clear.title = 'Deselect tree (Esc)';
    clear.addEventListener('click', () => {
      rtsController?.clearSelection?.();
      lastSelSignature = '';
    });
    actions.appendChild(clear);
    info.append(titleRow, wood, bar, hint, actions);
    card.append(thumb, info);
    selBody.appendChild(card);
  }

  const RES_NODE_NAMES = { food: 'Berry Bush', berry: 'Berry Bush', berries: 'Berry Bush', wood: 'Timber', stone: 'Stone Outcrop', gold: 'Gold Vein', iron: 'Iron Deposit', coal: 'Coal Seam', oil: 'Oil Deposit' };
  const RES_NODE_UNITS = { food: 'Food', berry: 'Food', berries: 'Food', wood: 'Wood', stone: 'Stone', gold: 'Gold', iron: 'Iron', coal: 'Coal', oil: 'Oil' };

  /** Resource-object inspector (berry bush, stone outcrop, ore...): remaining amount, gatherers, one-tap assign. */
  function renderResourceInspector(node, state) {
    const card = document.createElement('div');
    card.className = 'civ-tree-card civ-res-card';
    const info = document.createElement('div');
    info.className = 'civ-tree-info';
    const key = String(node.type || node.resourceType || 'food');
    const title = document.createElement('div');
    title.className = 'civ-tree-title';
    title.textContent = RES_NODE_NAMES[key] || (key.charAt(0).toUpperCase() + key.slice(1) + ' Node');
    const amt = document.createElement('div');
    amt.className = 'civ-tree-wood civ-res-amount';
    const max = Number.isFinite(node.maxAmount) ? node.maxAmount : node.amount;
    amt.textContent = Math.ceil(node.amount) + ' / ' + Math.ceil(max) + ' ' + (RES_NODE_UNITS[key] || key);
    const gatherers = (Array.isArray(state?.civUnits) ? state.civUnits : []).filter((u) => u && u.action !== 'dead' && (u.targetResourceId === node.id || u.resourceId === node.id || u.gatherTargetId === node.id)).length;
    const gat = document.createElement('div');
    gat.className = 'civ-sel-hint civ-res-gatherers';
    gat.textContent = 'Gatherers: ' + gatherers;
    const actions = document.createElement('div');
    actions.className = 'civ-tree-actions';
    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'civ-mini-btn civ-tree-send';
    send.dataset.action = 'send-villager-resource';
    send.textContent = 'Assign Nearest Villager';
    send.addEventListener('click', () => {
      const v = nearestPlayerVillager(currentGame?.state, node.x, node.y);
      if (!v) return;
      currentGame?.civOrder?.([v.id], { type: 'gather', resourceId: node.id });
      playCivSfx('order', { orderType: 'gather' });
      lastSelSignature = '';
    });
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'civ-mini-btn civ-tree-clear';
    clear.dataset.action = 'deselect-resource';
    clear.textContent = 'Deselect';
    clear.addEventListener('click', () => { rtsController?.clearSelection?.(); lastSelSignature = ''; });
    actions.append(send, clear);
    info.append(title, amt, gat, actions);
    card.appendChild(info);
    selBody.appendChild(card);
  }

  function renderSelectionPanel(state, faction) {
    const sel = rtsController?.getSelection?.() || {
      selectedUnitIds: [],
      selectedBuildingId: null,
      pendingBuildTypeId: null,
      attackMoveArmed: false,
      activeFormation: 'line',
    };
    const stockpile = faction?.stockpile || {};
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);
    const eraIdx = Number(faction?.eraIndex) || 0;

    // Campaign: the bottom-centre panel follows the controller selection,
    // but also honours a selection placed directly on state (harvested in
    // update() into campaignExternalSelIds) so externally-set selections
    // show up exactly like controller selections.
    const isCampaignSel = !!state?.history10k?.enabled;
    const effectiveUnitIds = (isCampaignSel && campaignExternalSelIds.length > 0)
      ? campaignExternalSelIds.slice()
      : (Array.isArray(sel.selectedUnitIds) ? sel.selectedUnitIds : []);

    let bld = null;
    if (sel.selectedBuildingId != null && Array.isArray(state?.civBuildings)) {
      bld = state.civBuildings.find((b) => b && b.id === sel.selectedBuildingId) || null;
    }

    const allUnits = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const selSet = new Set(effectiveUnitIds);
    const selectedUnits = effectiveUnitIds.length > 0
      ? allUnits.filter((u) => u && selSet.has(u.id))
      : [];
    const treeSelTile = sel.selectedTreeTile || null;
    const treeGrove = treeSelTile && state ? getTreeGrove(state, treeSelTile.tx, treeSelTile.ty) : null;
    const showTree = Boolean(treeGrove) && !sel.pendingBuildTypeId && !bld && selectedUnits.length === 0;
    const resNode = sel.selectedResourceId != null && Array.isArray(state?.civResources)
      ? state.civResources.find((r) => r && r.id === sel.selectedResourceId && !(Number.isFinite(r.amount) && r.amount <= 0)) || null
      : null;
    const showRes = Boolean(resNode) && !showTree && !sel.pendingBuildTypeId && !bld && selectedUnits.length === 0;

    // Campaign split layout: the selection panel only exists while units,
    // a building, or a placement are active.
    if (isCampaignSel) {
      const hasCampaignSel = Boolean(sel.pendingBuildTypeId) || Boolean(bld) || selectedUnits.length > 0 || showTree || showRes;
      selSection.hidden = !hasCampaignSel;
      selSection.classList.toggle('campaign-sel-empty', !hasCampaignSel);
      if (!hasCampaignSel && campaignArmedOrder) disarmCampaignOrder();
    } else {
      selSection.hidden = false;
      selSection.classList.remove('campaign-sel-empty');
    }

    const singleUnit = selectedUnits.length === 1 ? selectedUnits[0] : null;
    const passengerSig = singleUnit
      ? (Array.isArray(singleUnit.passengers) ? singleUnit.passengers.length : (Number(singleUnit.passengerCount) || 0))
      : 0;
    const curTick = Number(state?.tick) || 0;
    const sortieCdSig = singleUnit
      ? Math.max(0, Math.ceil(Number(
        singleUnit.sortieCooldownUntilTick != null
          ? Number(singleUnit.sortieCooldownUntilTick) - curTick
          : (singleUnit.sortieCooldown ?? singleUnit.cooldown ?? singleUnit.cooldownTicks)
      ) || 0))
      : 0;
    const singleSig = singleUnit
      ? `${singleUnit.id}:${Math.round(singleUnit.hp ?? 0)}:${singleUnit.action}:${singleUnit.carryType ?? ''}:${Math.floor(singleUnit.carryAmt ?? 0)}:${singleUnit.homeBuildingId ?? ''}:${singleUnit.vehicleId ?? ''}:${singleUnit.stance ?? ''}:${isUnitLowSupply(singleUnit) ? 1 : 0}:${passengerSig}:${sortieCdSig}:${singleUnit.targetResourceId ?? ''}:${singleUnit.targetDeerId ?? ''}:${singleUnit.targetBuildingId ?? ''}`
      : '';

    // Campaign command availability (Repair/Deposit/Gather enable state
    // and tooltips) depends on live world facts outside the selection:
    // damaged own buildings, any live resource node, and carried cargo.
    let campaignCmdSig = '';
    if (isCampaignSel && selectedUnits.length > 0) {
      const pfIdForSig = faction?.id ?? PLAYER_FACTION_ID;
      let damagedCountSig = 0;
      const allBldsSig = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      for (let i = 0; i < allBldsSig.length; i++) {
        const bb = allBldsSig[i];
        if (!bb || bb.factionId !== pfIdForSig || !bb.completed) continue;
        const bbMax = Number(bb.maxHp ?? BUILDING_BY_ID[bb.typeId]?.hp) || 0;
        if (bbMax > 0 && Number(bb.hp ?? bbMax) < bbMax && Number(bb.hp ?? bbMax) > 0) damagedCountSig++;
      }
      const anyResSig = (Array.isArray(state?.civResources) ? state.civResources : []).some(
        (r) => r && !(Number.isFinite(r.amount) && r.amount <= 0),
      ) ? 1 : 0;
      const carrySig = selectedUnits
        .map((u) => `${Math.floor(Number(u?.carryAmt) || 0)}:${u?.carryType ?? ''}:${u?.targetResourceId ?? ''}:${u?.action ?? ''}`)
        .join(',');
      campaignCmdSig = `${damagedCountSig}:${anyResSig}:${carrySig}:${campaignArmedOrder?.kind ?? ''}`;
    }

    const queueSig = bld && Array.isArray(bld.trainQueue)
      ? bld.trainQueue.map((q) => `${q.typeId}:${Math.round(q.remainingTicks)}`).join(',')
      : '';
    const rallyXVal = bld?.rallyPoint?.x ?? bld?.rallyX;
    const rallyYVal = bld?.rallyPoint?.y ?? bld?.rallyY;
    const rallySig = bld && Number.isFinite(rallyXVal) && Number.isFinite(rallyYVal)
      ? `${Math.round(rallyXVal)},${Math.round(rallyYVal)}`
      : '';

    const sig = [
      sel.selectedBuildingId ?? '',
      showTree ? 'tree:' + treeGrove.key + ':' + Math.floor(treeGrove.amount) + ':' + treeGrove.stage : '',
      showRes ? 'res:' + resNode.id + ':' + Math.floor(resNode.amount) : '',
      bld ? `${Math.round(bld.hp ?? 0)}:${bld.completed ? 1 : 0}:${Math.round(bld.buildProgress ?? 0)}:${Math.max(0, Math.ceil(Number(bld.missileCooldownUntilTick != null ? Number(bld.missileCooldownUntilTick) - curTick : (bld.missileCooldown ?? bld.cooldown ?? bld.cooldownTicks)) || 0))}:${queueSig}:${rallySig}:${(bld.typeId === 'train_station' || bld.typeId === 'bus_depot' || bld.typeId === 'market') ? `${state?.splineNet?.segments?.length || 0}:${state?.splineNet?.vehicles?.length || 0}:${state?.civStats?.transitDeliveries || 0}` : ''}` : '',
      effectiveUnitIds.join(','),
      isCampaignSel ? 1 : 0,
      singleSig,
      campaignCmdSig,
      sel.pendingBuildTypeId ?? '',
      sel.attackMoveArmed ? 1 : 0,
      sel.activeFormation || 'line',
      selectedUnits[0]?.stance || '',
      eraIdx,
      unlockedSet.size,
      Math.floor(stockpile.food || 0),
      Math.floor(stockpile.wood || 0),
      Math.floor(stockpile.stone || 0),
      Math.floor(stockpile.gold || 0),
      Math.floor(stockpile.iron || 0),
      Math.floor(stockpile.oil || 0),
      Math.floor(stockpile.compute || 0),
    ].join('|');

    if (sig === lastSelSignature) return;
    const prevScroll = selBody.scrollTop;
    const prevContext = selBody.dataset.selContext || '';
    const nextContext = sel.pendingBuildTypeId
      ? `place:${sel.pendingBuildTypeId}`
      : showTree
        ? 'tree:' + treeGrove.key
        : showRes
        ? 'res:' + resNode.id
        : bld
        ? `bld:${bld.id}`
        : selectedUnits.length > 0
          ? `units:${effectiveUnitIds.join(',')}`
          : 'empty';
    lastSelSignature = sig;
    selBody.dataset.selContext = nextContext;
    selBody.replaceChildren();
    const restoreScroll = () => {
      if (prevContext === nextContext && prevScroll > 0) {
        selBody.scrollTop = prevScroll;
      } else {
        selBody.scrollTop = 0;
      }
    };

    if (showTree) {
      renderTreeInspector(treeGrove, state);
      restoreScroll();
      return;
    }
    if (showRes) {
      renderResourceInspector(resNode, state);
      restoreScroll();
      return;
    }

    if (sel.pendingBuildTypeId) {
      const bDef = extraBuildingById?.[sel.pendingBuildTypeId] || BUILDING_BY_ID[sel.pendingBuildTypeId];
      if (!isCampaignSel) {
        const msg = document.createElement('div');
        msg.className = 'civ-sel-summary';
        msg.textContent = `Placing: ${bDef ? bDef.name : sel.pendingBuildTypeId}`;
        const hint = document.createElement('div');
        hint.className = 'civ-sel-hint';
        hint.textContent = 'Left-click on land to place (Shift+click to keep placing, Right-click or Esc to cancel).';
        selBody.append(msg, hint);
        restoreScroll();
        return;
      }

      const card = document.createElement('div');
      card.className = 'campaign-place-card';

      const thumb = document.createElement('div');
      thumb.className = 'campaign-place-thumb';
      appendIllustratedBuildingIcon(thumb, sel.pendingBuildTypeId, bDef, eraIdx);

      const info = document.createElement('div');
      info.className = 'campaign-place-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'campaign-place-title-row';
      const titleEl = document.createElement('div');
      titleEl.className = 'campaign-sel-title';
      titleEl.textContent = `Placing: ${bDef ? bDef.name : sel.pendingBuildTypeId}`;
      titleRow.appendChild(titleEl);

      if (bDef?.footprint?.w && bDef?.footprint?.h) {
        const fpBadge = document.createElement('span');
        fpBadge.className = 'campaign-place-tag';
        fpBadge.textContent = `${bDef.footprint.w}×${bDef.footprint.h}`;
        titleRow.appendChild(fpBadge);
      }
      if (Number(bDef?.popCap) > 0) {
        const popTag = document.createElement('span');
        popTag.className = 'campaign-place-tag';
        popTag.textContent = `+${bDef.popCap} Pop`;
        titleRow.appendChild(popTag);
      }

      const costRow = document.createElement('div');
      costRow.className = 'campaign-place-costs';
      const costLbl = document.createElement('span');
      costLbl.className = 'campaign-place-cost-lbl';
      costLbl.textContent = 'Cost:';
      costRow.appendChild(costLbl);
      appendCostChips(costRow, bDef?.cost, stockpile);

      const descEl = document.createElement('div');
      descEl.className = 'campaign-place-desc';
      if (bDef?.desc) {
        descEl.textContent = bDef.desc;
        descEl.title = bDef.desc;
      }

      const hint = document.createElement('div');
      hint.className = 'civ-sel-hint campaign-place-hint';
      hint.textContent = 'Click land to place · Shift+click to repeat · Right-click or Esc to cancel';

      info.append(titleRow, costRow);
      if (bDef?.desc) info.appendChild(descEl);
      info.appendChild(hint);

      const actions = document.createElement('div');
      actions.className = 'campaign-place-actions';
      const cancelBtn = makeCampaignCommandButton(
        'cancel',
        'Cancel',
        'Cancel building placement (Right-click or Esc)',
        () => {
          rtsController?.setPendingBuild?.(null);
          splineBuildTool?.disarm?.();
          onToolClear?.();
          onToolbarRefresh?.();
          playCivSfx('select');
          lastSelSignature = '';
          update();
        },
      );
      cancelBtn.classList.add('campaign-place-cancel');
      actions.appendChild(cancelBtn);

      card.append(thumb, info, actions);
      selBody.appendChild(card);
      restoreScroll();
      return;
    }

    if (bld) {
      const def = BUILDING_BY_ID[bld.typeId];
      const maxHp = Number(bld.maxHp ?? def?.hp) || 100;
      const curHp = Math.max(0, Math.round(Number(bld.hp ?? maxHp)));
      const hpPct = Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100));

      const isProdBld = (Array.isArray(def?.trainsUnits) && def.trainsUnits.length > 0) ||
        (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId]?.length > 0);
      const rx = bld.rallyPoint?.x ?? bld.rallyX;
      const ry = bld.rallyPoint?.y ?? bld.rallyY;

      if (isCampaignSel) {
        const bHead = document.createElement('div');
        bHead.className = 'campaign-bld-head';

        const bThumb = document.createElement('div');
        bThumb.className = 'campaign-bld-thumb';
        appendIllustratedBuildingIcon(bThumb, bld.typeId, def, eraIdx);

        const bInfo = document.createElement('div');
        bInfo.className = 'campaign-bld-info';

        const bTop = document.createElement('div');
        bTop.className = 'campaign-bld-title-row';
        const title = document.createElement('div');
        title.className = 'campaign-sel-title';
        title.textContent = def ? def.name : bld.typeId;
        const hpChip = document.createElement('span');
        hpChip.className = 'campaign-bld-hp-text';
        hpChip.textContent = `HP ${curHp}/${maxHp}`;
        bTop.append(title, hpChip);

        const hpBar = document.createElement('div');
        hpBar.className = 'civ-hp-bar campaign-bld-hp-bar';
        const hpFill = document.createElement('div');
        hpFill.className = 'civ-hp-fill';
        hpFill.style.width = `${hpPct.toFixed(1)}%`;
        hpBar.appendChild(hpFill);

        bInfo.append(bTop, hpBar);

        if (!bld.completed) {
          const work = Number(def?.buildWork) || 100;
          const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
          const stEl = document.createElement('div');
          stEl.className = 'civ-sel-hint';
          stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
          bInfo.appendChild(stEl);
          bHead.append(bThumb, bInfo);
          selBody.appendChild(bHead);
          restoreScroll();
          return;
        }

        if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
          const rallyEl = document.createElement('div');
          rallyEl.className = 'civ-sel-hint civ-rally-line';
          rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
            ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
            : '🚩 Rally: Default';
          bInfo.appendChild(rallyEl);
        }

        bHead.append(bThumb, bInfo);

        if (typeof currentGame?.civSetRally === 'function' || typeof currentGame?.dispatch === 'function') {
          const bActions = document.createElement('div');
          bActions.className = 'campaign-bld-actions';
          const gpBtn = makeCampaignCommandButton(
            'gather-point',
            'Set Rally',
            'Set Gathering Point — then click the map where new units should gather',
            () => armCampaignOrder({ kind: 'gather-point', buildingId: bld.id, unitIds: [] }),
          );
          gpBtn.classList.add('campaign-bld-rally-btn');
          gpBtn.classList.toggle('active', campaignArmedOrder?.kind === 'gather-point' && campaignArmedOrder?.buildingId === bld.id);
          bActions.appendChild(gpBtn);
          bHead.appendChild(bActions);
        }

        selBody.appendChild(bHead);
      } else {
        const title = document.createElement('div');
        title.className = 'civ-sel-summary';
        title.textContent = `${def ? def.name : bld.typeId} — HP ${curHp}/${maxHp}`;
        selBody.appendChild(title);

        const hpBar = document.createElement('div');
        hpBar.className = 'civ-hp-bar';
        const hpFill = document.createElement('div');
        hpFill.className = 'civ-hp-fill';
        hpFill.style.width = `${hpPct.toFixed(1)}%`;
        hpBar.appendChild(hpFill);
        selBody.appendChild(hpBar);

        if (!bld.completed) {
          const work = Number(def?.buildWork) || 100;
          const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
          const stEl = document.createElement('div');
          stEl.className = 'civ-sel-hint';
          stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
          selBody.appendChild(stEl);
          restoreScroll();
          return;
        }

        if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
          const rallyEl = document.createElement('div');
          rallyEl.className = 'civ-sel-hint civ-rally-line';
          rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
            ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
            : '🚩 Rally: Default';
          selBody.appendChild(rallyEl);
        }
      }

      if (Array.isArray(bld.trainQueue) && bld.trainQueue.length > 0) {
        const qRow = document.createElement('div');
        qRow.className = 'civ-queue-row';
        for (let i = 0; i < bld.trainQueue.length; i++) {
          const q = bld.trainQueue[i];
          const uDef = UNIT_BY_ID[q.typeId];
          const chip = document.createElement('span');
          chip.className = 'civ-queue-chip';
          if (i === 0 && q.totalTicks > 0) {
            const pct = Math.max(0, Math.min(100, Math.round((1 - q.remainingTicks / q.totalTicks) * 100)));
            chip.textContent = `${uDef ? uDef.name : q.typeId} ${pct}%`;
          } else {
            chip.textContent = uDef ? uDef.name : q.typeId;
          }
          qRow.appendChild(chip);
        }
        selBody.appendChild(qRow);
      }

      // Dynamically gather trainable units including Naval & Air units when defined/unlocked
      const baseTrainable = Array.isArray(def?.trainsUnits)
        ? def.trainsUnits
        : (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId] || []);
      const extraForBld = CIV_UNIT_TYPES
        .filter((u) => u.trainBuilding === bld.typeId && !baseTrainable.includes(u.id))
        .map((u) => u.id);
      const trainable = [...baseTrainable, ...extraForBld];

      if (bld.typeId === 'train_station' || bld.typeId === 'bus_depot' || bld.typeId === 'market') {
        const segs = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
        const vehs = Array.isArray(state?.splineNet?.vehicles) ? state.splineNet.vehicles : [];
        const wantKind = bld.typeId === 'train_station' ? 'rail' : (bld.typeId === 'bus_depot' ? 'road' : null);
        const activeSegs = wantKind ? segs.filter((s) => s && s.kind === wantKind).length : segs.length;
        const connectedVehs = wantKind ? vehs.filter((v) => v && v.kind === wantKind) : vehs;
        const tradeUnits = bld.typeId === 'market'
          ? allUnits.filter((u) => u && u.factionId === bld.factionId && u.action !== 'dead' && (u.typeId === 'trade_cart' || u.typeId === 'bullock_cart' || u.typeId === 'merchant_truck')).length
          : 0;
        const totalConnected = connectedVehs.length + tradeUnits;
        let onboard = 0;
        for (let vi = 0; vi < connectedVehs.length; vi++) {
          const v = connectedVehs[vi];
          onboard += Array.isArray(v?.passengers) ? v.passengers.length : (Number(v?.passengerCount) || 0);
        }
        const explicitRate = Number(bld.goldPerMin ?? bld.cargoRate ?? bld.transitGoldRate);
        const goldCargoRate = Number.isFinite(explicitRate) && explicitRate > 0
          ? Math.round(explicitRate)
          : (connectedVehs.length * (wantKind === 'rail' ? 18 : 10) + tradeUnits * 12 + onboard * 2);

        const routeCard = document.createElement('div');
        routeCard.className = 'civ-transit-route-summary';
        routeCard.dataset.buildingType = bld.typeId;

        const rHead = document.createElement('div');
        rHead.className = 'civ-transit-route-head';
        rHead.textContent = '🛤️ Transit Route Summary';

        const rGrid = document.createElement('div');
        rGrid.className = 'civ-transit-route-grid';
        const segStat = document.createElement('span');
        segStat.textContent = `Segments: ${activeSegs}`;
        const vehStat = document.createElement('span');
        vehStat.textContent = `Vehicles: ${totalConnected}`;
        const rateStat = document.createElement('span');
        rateStat.textContent = `Rate: +${goldCargoRate} 🪙/min`;
        rGrid.append(segStat, vehStat, rateStat);

        routeCard.append(rHead, rGrid);
        selBody.appendChild(routeCard);
      }

      if (bld.typeId === 'missile_silo') {
        const missileCd = Math.max(0, Math.ceil(Number(
          bld.missileCooldownUntilTick != null
            ? Number(bld.missileCooldownUntilTick) - curTick
            : (bld.missileCooldown ?? bld.cooldown ?? bld.cooldownTicks)
        ) || 0));
        const missileCost = def?.missileCost || { gold: 150, iron: 100 };
        const affordOk = canAfford(stockpile, missileCost);
        const target = findBestEnemyTarget(state, Number(bld.x) || 0, Number(bld.y) || 0, { preferPriorityBuilding: true });

        const siloBar = document.createElement('div');
        siloBar.className = 'civ-context-actions';
        siloBar.dataset.control = 'missile-silo-actions';

        const statusChip = document.createElement('span');
        statusChip.className = `civ-meta-tag ${missileCd > 0 ? 'civ-supply-low' : 'civ-supply-ok'}`;
        statusChip.dataset.control = 'missile-silo-status';
        statusChip.textContent = missileCd > 0
          ? `⏳ Cooldown: ${missileCd}`
          : `Ready • Cost: ${formatCostCompact(missileCost)}`;

        const launchBtn = document.createElement('button');
        launchBtn.type = 'button';
        launchBtn.className = 'civ-mini-btn civ-context-btn';
        launchBtn.dataset.siloAction = 'launch-missile';
        launchBtn.textContent = '🚀 Launch Missile';
        launchBtn.disabled = missileCd > 0 || !target || !affordOk;
        launchBtn.title = !target
          ? 'No enemy target detected'
          : missileCd > 0
            ? `Silo reloading (${missileCd} ticks remaining)`
            : !affordOk
              ? `Requires ${formatCostCompact(missileCost)}`
              : `Strike ${target.label} at (${target.x}, ${target.y})`;
        launchBtn.addEventListener('click', () => {
          if (!target) return;
          if (typeof currentGame?.dispatch === 'function') {
            currentGame.dispatch('civLaunchMissile', { siloId: bld.id, x: target.x, y: target.y });
          } else if (typeof currentGame?.civLaunchMissile === 'function') {
            currentGame.civLaunchMissile(bld.id, target.x, target.y);
          } else {
            return;
          }
          playCivSfx('order');
          lastSelSignature = '';
          update();
        });

        siloBar.append(statusChip, launchBtn);
        selBody.appendChild(siloBar);
      }

      if (trainable.length > 0) {
        const trainGrid = document.createElement('div');
        trainGrid.className = isCampaignSel ? 'civ-cmd-grid campaign-train-grid' : 'civ-cmd-grid';
        trainGrid.style.marginTop = isCampaignSel ? '5px' : '6px';
        const bldFactionColor = faction?.color || getFactionBadgeMeta(bld.factionId).color;
        for (let i = 0; i < trainable.length; i++) {
          const uid = trainable[i];
          const uDef = UNIT_BY_ID[uid];
          if (!uDef) continue;
          const reqEra = ERA_BY_ID[uDef.eraId]?.index ?? 0;
          const eraOk = eraIdx >= reqEra;
          const techOk = !uDef.techReq || unlockedSet.has(uDef.techReq);
          // Hide future Naval/Air units until their era/tech unlocks, keeping palette clean
          if (EXTRA_UNIT_IDS.has(uid) && !(eraOk && techOk)) continue;
          const affordOk = canAfford(stockpile, uDef.cost);

          const tBtn = document.createElement('button');
          tBtn.type = 'button';
          tBtn.className = isCampaignSel ? 'civ-cmd-btn campaign-train-card' : 'civ-cmd-btn';
          tBtn.dataset.unitId = uDef.id;
          tBtn.disabled = !(eraOk && techOk && affordOk);
          const isMounted = isUnitDefMounted(uDef);
          const isFirearms = isUnitDefFirearms(uDef);
          const reqTechDef = uDef.techReq ? TECH_BY_ID[uDef.techReq] : null;
          const reqEraName = ERA_BY_ID[uDef.eraId]?.name || uDef.eraId;
          const tagParts = [];
          if (isMounted) tagParts.push('Mounted');
          if (isFirearms) tagParts.push('Firearms');
          const tagSuffix = tagParts.length ? ` [${tagParts.join(' • ')}]` : '';

          let lockReasonShort = '';
          if (!eraOk) {
            lockReasonShort = `Req: ${reqEraName}`;
            tBtn.dataset.lockReason = 'era';
            tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Requires ${reqEraName}${reqTechDef ? ` & Tech: ${reqTechDef.name}` : ''}`;
          } else if (!techOk) {
            lockReasonShort = `Tech: ${reqTechDef?.name || uDef.techReq}`;
            tBtn.dataset.lockReason = 'tech';
            tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Research ${reqTechDef?.name || uDef.techReq}${reqTechDef?.desc ? ` (${reqTechDef.desc})` : ''}`;
          } else if (!affordOk) {
            lockReasonShort = 'Need resources';
            tBtn.dataset.lockReason = 'cost';
            tBtn.title = `${uDef.name}${tagSuffix} — Insufficient resources (Cost: ${formatCostCompact(uDef.cost)}) — ${uDef.desc}`;
          } else {
            tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} (Pop ${uDef.popCost}${reqTechDef ? ` • Unlocked by ${reqTechDef.name}` : ''}) — ${uDef.desc}`;
          }
          tBtn.setAttribute('aria-label', tBtn.title);

          if (isCampaignSel) {
            const topRow = document.createElement('span');
            topRow.className = 'campaign-train-top';

            const uThumb = document.createElement('span');
            uThumb.className = 'campaign-train-icon';
            appendIllustratedUnitIcon(uThumb, uDef.id, uDef.name, eraIdx, bldFactionColor);

            const titleWrap = document.createElement('span');
            titleWrap.className = 'campaign-train-title-wrap';
            const nEl = document.createElement('span');
            nEl.className = 'civ-cmd-name';
            nEl.textContent = `Train ${uDef.name}`;
            titleWrap.appendChild(nEl);

            if (isMounted || isFirearms) {
              const badgeRow = document.createElement('span');
              badgeRow.className = 'campaign-train-badges';
              if (isMounted) {
                const mb = document.createElement('span');
                mb.className = 'civ-hud-badge is-mounted';
                mb.textContent = 'Mounted';
                badgeRow.appendChild(mb);
              }
              if (isFirearms) {
                const fb = document.createElement('span');
                fb.className = 'civ-hud-badge is-firearms';
                fb.textContent = 'Firearms';
                badgeRow.appendChild(fb);
              }
              titleWrap.appendChild(badgeRow);
            }

            topRow.append(uThumb, titleWrap);

            const cEl = document.createElement('span');
            cEl.className = 'civ-cmd-cost campaign-train-costs';
            appendCostChips(cEl, uDef.cost, stockpile);

            tBtn.append(topRow, cEl);
            if (lockReasonShort) {
              const reasonEl = document.createElement('span');
              reasonEl.className = !eraOk || !techOk
                ? 'campaign-train-reason is-locked'
                : 'campaign-train-reason is-unaffordable';
              reasonEl.textContent = !eraOk || !techOk ? `🔒 ${lockReasonShort}` : lockReasonShort;
              tBtn.appendChild(reasonEl);
            }
          } else {
            const headRow = document.createElement('span');
            headRow.className = 'civ-cmd-head';
            const nEl = document.createElement('span');
            nEl.className = 'civ-cmd-name';
            nEl.textContent = `Train ${uDef.name}`;
            headRow.appendChild(nEl);

            if (isMounted) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              headRow.appendChild(mb);
            }
            if (isFirearms) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              headRow.appendChild(fb);
            }

            const cEl = document.createElement('span');
            cEl.className = 'civ-cmd-cost';
            cEl.textContent = formatCostCompact(uDef.cost);
            tBtn.append(headRow, cEl);
          }

          tBtn.addEventListener('click', () => {
            const res = currentGame?.civTrain?.(bld.id, uDef.id);
            if (res && res.ok !== false) {
              playCivSfx('select');
              lastSelSignature = '';
              update();
            }
          });
          trainGrid.appendChild(tBtn);
        }
        selBody.appendChild(trainGrid);
      } else {
        const hint = document.createElement('div');
        hint.className = 'civ-sel-hint';
        hint.textContent = def?.desc || 'Civilization structure.';
        selBody.appendChild(hint);
      }
      restoreScroll();
      return;
    }

    // Live Citizen / Unit Inspector when exactly 1 unit is selected
    if (singleUnit) {
      const uDef = UNIT_BY_ID[singleUnit.typeId];
      const maxHp = Number(singleUnit.maxHp ?? uDef?.hp) || 50;
      const curHp = Math.max(0, Math.round(Number(singleUnit.hp ?? maxHp)));
      const hpPct = Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100));

      if (isCampaignSel) appendCampaignUnitSelectionHeader(selBody, selectedUnits, state, faction);

      const insp = document.createElement('div');
      insp.className = 'civ-inspector';

      const topRow = document.createElement('div');
      topRow.className = 'civ-inspector-top';
      const nameEl = document.createElement('div');
      nameEl.className = 'civ-sel-summary';
      nameEl.textContent = `${uDef ? uDef.name : singleUnit.typeId} #${singleUnit.id} — HP ${curHp}/${maxHp}`;
      topRow.appendChild(nameEl);
      insp.appendChild(topRow);

      const hpBar = document.createElement('div');
      hpBar.className = 'civ-hp-bar';
      const hpFill = document.createElement('div');
      hpFill.className = 'civ-hp-fill';
      hpFill.style.width = `${hpPct.toFixed(1)}%`;
      hpBar.appendChild(hpFill);
      insp.appendChild(hpBar);

      const actEl = document.createElement('div');
      actEl.className = 'civ-inspector-action';
      actEl.textContent = `Status: ${formatUnitAction(singleUnit)}`;
      insp.appendChild(actEl);

      const metaRow = document.createElement('div');
      metaRow.className = 'civ-inspector-meta';

      // Home Hut tag
      const homeTag = document.createElement('span');
      homeTag.className = 'civ-meta-tag';
      homeTag.textContent = singleUnit.homeBuildingId != null
        ? `🏠 Home #${singleUnit.homeBuildingId}`
        : '🏠 No Home Hut';
      metaRow.appendChild(homeTag);

      // Supply Status tag
      const lowSupply = isUnitLowSupply(singleUnit);
      const supTag = document.createElement('span');
      supTag.className = `civ-meta-tag ${lowSupply ? 'civ-supply-low' : 'civ-supply-ok'}`;
      supTag.textContent = lowSupply ? '⚠ Low Supply' : '✓ Supplied';
      metaRow.appendChild(supTag);

      // Carry load tag
      const carryAmt = Math.floor(Number(singleUnit.carryAmt) || 0);
      if (carryAmt > 0 || !isMilitaryUnit(singleUnit)) {
        const carryCap = Number(uDef?.carryCap) || 10;
        const cIcon = singleUnit.carryType ? (RES_ICON_BY_ID[singleUnit.carryType] || '') : '🎒';
        const cType = singleUnit.carryType ? ` ${capitalize(String(singleUnit.carryType))}` : '';
        const carryTag = document.createElement('span');
        carryTag.className = 'civ-meta-tag';
        carryTag.textContent = `${cIcon} Carry: ${carryAmt}/${carryCap}${cType}`;
        metaRow.appendChild(carryTag);
      }

      if (isUnitDefMounted(uDef)) {
        const mTag = document.createElement('span');
        mTag.className = 'civ-hud-badge is-mounted';
        mTag.textContent = 'Mounted';
        metaRow.appendChild(mTag);
      }
      if (isUnitDefFirearms(uDef)) {
        const fTag = document.createElement('span');
        fTag.className = 'civ-hud-badge is-firearms';
        fTag.textContent = 'Firearms';
        metaRow.appendChild(fTag);
      }

      if (singleUnit.typeId === 'transport_ship') {
        const pCount = Array.isArray(singleUnit.passengers)
          ? singleUnit.passengers.length
          : (Number(singleUnit.passengerCount) || 0);
        const pCap = Number(singleUnit.passengerCap ?? uDef?.passengerCap) || 6;
        const pTag = document.createElement('span');
        pTag.className = 'civ-meta-tag';
        pTag.dataset.control = 'transport-passengers';
        pTag.textContent = `⛵ Passengers: ${pCount}/${pCap}`;
        metaRow.appendChild(pTag);
      }

      insp.appendChild(metaRow);

      // Contextual Spy Actions: Sabotage, Bribe, Steal Tech
      if (singleUnit.typeId === 'spy') {
        const allBlds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
        let nearestEnemyBld = null;
        let bestBldDist = Infinity;
        for (let i = 0; i < allBlds.length; i++) {
          const b = allBlds[i];
          if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
          const d = Math.hypot((b.x || 0) - (singleUnit.x || 0), (b.y || 0) - (singleUnit.y || 0));
          if (d < bestBldDist) { bestBldDist = d; nearestEnemyBld = b; }
        }
        let nearestEnemyUnit = null;
        let bestUnitDist = Infinity;
        for (let i = 0; i < allUnits.length; i++) {
          const u = allUnits[i];
          if (!u || u.factionId === PLAYER_FACTION_ID || u.action === 'dead') continue;
          const d = Math.hypot((u.x || 0) - (singleUnit.x || 0), (u.y || 0) - (singleUnit.y || 0));
          if (d < bestUnitDist) { bestUnitDist = d; nearestEnemyUnit = u; }
        }
        const rivalFactions = Array.isArray(state?.civFactions)
          ? state.civFactions.filter((f) => f && f.id !== PLAYER_FACTION_ID && !f.isPlayer)
          : [];
        const targetFactionId = nearestEnemyBld?.factionId ?? nearestEnemyUnit?.factionId ?? rivalFactions[0]?.id ?? null;

        const spyBar = document.createElement('div');
        spyBar.className = 'civ-context-actions';
        spyBar.dataset.control = 'spy-actions';

        const dispatchSpy = (action) => {
          const targetId =
            action === 'sabotage'
              ? (nearestEnemyBld?.id ?? targetFactionId)
              : action === 'bribe'
                ? (nearestEnemyUnit?.id ?? targetFactionId)
                : targetFactionId;
          const payload = {
            spyId: singleUnit.id,
            action,
            targetId,
            targetBuildingId: nearestEnemyBld?.id ?? null,
            targetUnitId: nearestEnemyUnit?.id ?? null,
            targetFactionId,
          };
          if (typeof currentGame?.dispatch === 'function') {
            currentGame.dispatch('civSpyAction', payload);
          } else if (typeof currentGame?.civSpyAction === 'function') {
            currentGame.civSpyAction(payload);
          } else {
            return;
          }
          playCivSfx('order');
          lastSelSignature = '';
          update();
        };

        const spyDefs = [
          ['sabotage', '💣 Sabotage', !nearestEnemyBld && targetFactionId == null, 'Sabotage nearest enemy building'],
          ['bribe', '💰 Bribe', !nearestEnemyUnit && targetFactionId == null, 'Bribe nearest enemy unit'],
          ['steal_tech', '🧪 Steal Tech', targetFactionId == null, 'Steal technology from rival faction'],
        ];
        for (const [act, label, disabled, tip] of spyDefs) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'civ-mini-btn civ-context-btn';
          btn.dataset.spyAction = act;
          btn.textContent = label;
          btn.title = tip;
          btn.disabled = disabled;
          btn.addEventListener('click', () => dispatchSpy(act));
          spyBar.appendChild(btn);
        }
        insp.appendChild(spyBar);
      }

      // Contextual Transport Ship Actions: Embark Nearby & Disembark
      if (singleUnit.typeId === 'transport_ship') {
        const pCount = Array.isArray(singleUnit.passengers)
          ? singleUnit.passengers.length
          : (Number(singleUnit.passengerCount) || 0);
        const pCap = Number(singleUnit.passengerCap ?? uDef?.passengerCap) || 6;

        let nearestFriendly = null;
        let bestFriendDist = Infinity;
        for (let i = 0; i < allUnits.length; i++) {
          const u = allUnits[i];
          if (!u || u.id === singleUnit.id || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
          const uTypeDef = UNIT_BY_ID[u.typeId];
          if (uTypeDef?.isNaval || uTypeDef?.isAir) continue;
          const d = Math.hypot((u.x || 0) - (singleUnit.x || 0), (u.y || 0) - (singleUnit.y || 0));
          if (d < bestFriendDist) { bestFriendDist = d; nearestFriendly = u; }
        }

        const shipBar = document.createElement('div');
        shipBar.className = 'civ-context-actions';
        shipBar.dataset.control = 'transport-actions';

        const embarkBtn = document.createElement('button');
        embarkBtn.type = 'button';
        embarkBtn.className = 'civ-mini-btn civ-context-btn';
        embarkBtn.dataset.transportAction = 'embark';
        embarkBtn.textContent = '⬆️ Embark Nearby';
        embarkBtn.title = 'Load nearest friendly land unit onto this transport ship';
        embarkBtn.disabled = pCount >= pCap || !nearestFriendly;
        embarkBtn.addEventListener('click', () => {
          if (!nearestFriendly) return;
          if (typeof currentGame?.dispatch === 'function') {
            currentGame.dispatch('civEmbarkUnit', { transportId: singleUnit.id, unitId: nearestFriendly.id });
          } else if (typeof currentGame?.civEmbarkUnit === 'function') {
            currentGame.civEmbarkUnit({ transportId: singleUnit.id, unitId: nearestFriendly.id });
          } else {
            return;
          }
          playCivSfx('order');
          lastSelSignature = '';
          update();
        });

        const disembarkBtn = document.createElement('button');
        disembarkBtn.type = 'button';
        disembarkBtn.className = 'civ-mini-btn civ-context-btn';
        disembarkBtn.dataset.transportAction = 'disembark';
        disembarkBtn.textContent = '⬇️ Disembark';
        disembarkBtn.title = 'Unload all passengers onto nearby shore';
        disembarkBtn.disabled = pCount <= 0;
        disembarkBtn.addEventListener('click', () => {
          if (typeof currentGame?.dispatch === 'function') {
            currentGame.dispatch('civDisembarkTransport', { transportId: singleUnit.id, x: singleUnit.x, y: singleUnit.y });
          } else if (typeof currentGame?.civDisembarkTransport === 'function') {
            currentGame.civDisembarkTransport({ transportId: singleUnit.id, x: singleUnit.x, y: singleUnit.y });
          } else {
            return;
          }
          playCivSfx('order');
          lastSelSignature = '';
          update();
        });

        shipBar.append(embarkBtn, disembarkBtn);
        insp.appendChild(shipBar);
      }

      // Contextual Aircraft Carrier Action: Launch Air Sortie
      if (singleUnit.typeId === 'aircraft_carrier') {
        const sortieCd = Math.max(0, Math.ceil(Number(
          singleUnit.sortieCooldownUntilTick != null
            ? Number(singleUnit.sortieCooldownUntilTick) - curTick
            : (singleUnit.sortieCooldown ?? singleUnit.cooldown ?? singleUnit.cooldownTicks)
        ) || 0));
        const target = findBestEnemyTarget(state, Number(singleUnit.x) || 0, Number(singleUnit.y) || 0);

        const carrierBar = document.createElement('div');
        carrierBar.className = 'civ-context-actions';
        carrierBar.dataset.control = 'carrier-actions';

        const cdChip = document.createElement('span');
        cdChip.className = `civ-meta-tag ${sortieCd > 0 ? 'civ-supply-low' : 'civ-supply-ok'}`;
        cdChip.dataset.control = 'carrier-sortie-status';
        cdChip.textContent = sortieCd > 0 ? `⏳ Sortie CD: ${sortieCd}` : '✈️ Air Wing Ready';

        const sortieBtn = document.createElement('button');
        sortieBtn.type = 'button';
        sortieBtn.className = 'civ-mini-btn civ-context-btn';
        sortieBtn.dataset.carrierAction = 'air-sortie';
        sortieBtn.textContent = '✈️ Launch Air Sortie';
        sortieBtn.disabled = sortieCd > 0 || !target;
        sortieBtn.title = !target
          ? 'No enemy target detected'
          : sortieCd > 0
            ? `Air wing rearming (${sortieCd} ticks remaining)`
            : `Launch air sortie against ${target.label} at (${target.x}, ${target.y})`;
        sortieBtn.addEventListener('click', () => {
          if (!target) return;
          if (typeof currentGame?.dispatch === 'function') {
            currentGame.dispatch('civCarrierSortie', { carrierId: singleUnit.id, x: target.x, y: target.y });
          } else if (typeof currentGame?.civCarrierSortie === 'function') {
            currentGame.civCarrierSortie(singleUnit.id, target.x, target.y);
          } else {
            return;
          }
          playCivSfx('order');
          lastSelSignature = '';
          update();
        });

        carrierBar.append(cdChip, sortieBtn);
        insp.appendChild(carrierBar);
      }

      selBody.appendChild(insp);

      if (sel.attackMoveArmed) {
        const am = document.createElement('div');
        am.className = 'civ-attack-move-badge';
        am.textContent = '⚔️ Attack-Move Armed — Click destination (Esc to cancel)';
        selBody.appendChild(am);
      }

      appendFormationAndStanceControls(selBody, selectedUnits);
      restoreScroll();
      return;
    }

    if (selectedUnits.length > 1) {
      const counts = new Map();
      for (let i = 0; i < selectedUnits.length; i++) {
        const u = selectedUnits[i];
        counts.set(u.typeId, (counts.get(u.typeId) || 0) + 1);
      }
      const breakdown = Array.from(counts.entries())
        .map(([tid, cnt]) => `${cnt}× ${UNIT_BY_ID[tid]?.name || tid}`)
        .join(', ');
      if (isCampaignSel) {
        appendCampaignUnitSelectionHeader(selBody, selectedUnits, state, faction);
      } else {
        const sum = document.createElement('div');
        sum.className = 'civ-sel-summary';
        sum.textContent = `Selected (${selectedUnits.length}): ${breakdown}`;
        const hint = document.createElement('div');
        hint.className = 'civ-sel-hint';
        hint.textContent = 'Right-click: Move/Gather/Attack • A: Attack-Move • S: Stop • Ctrl+1..9: Group';
        selBody.append(sum, hint);
      }

      if (sel.attackMoveArmed) {
        const am = document.createElement('div');
        am.className = 'civ-attack-move-badge';
        am.textContent = '⚔️ Attack-Move Armed — Click destination (Esc to cancel)';
        selBody.appendChild(am);
      }

      appendFormationAndStanceControls(selBody, selectedUnits);
      restoreScroll();
      return;
    }

    const empty = document.createElement('div');
    empty.className = 'civ-sel-hint';
    empty.textContent = 'Click/drag units (double-click = all of type), press (.) for idle villager, or click a building to train & set rally.';
    selBody.appendChild(empty);
  }

  function renderTechTree() {
    if (!techModalOpen) return;
    const faction = getPlayerFaction();
    const eraIdx = Number(faction?.eraIndex) || 0;
    const unlockedList = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
    const unlockedSet = new Set(unlockedList);
    const activeRes = faction?.activeResearch || null;
    const stockpile = faction?.stockpile || {};

    const progressPct = activeRes && activeRes.required > 0
      ? Math.min(100, Math.round(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
      : 0;

    const sig = [
      eraIdx,
      unlockedList.length,
      activeRes ? `${activeRes.techId}:${progressPct}` : '',
      Math.floor(stockpile.science || 0),
      Math.floor(stockpile.compute || 0),
      Math.floor(stockpile.gold || 0),
    ].join('|');
    if (sig === lastTechSignature) return;
    lastTechSignature = sig;

    const curEra = CIV_ERAS[eraIdx] || CIV_ERAS[0];
    const activeTechName = activeRes?.techId ? (TECH_BY_ID[activeRes.techId]?.name || activeRes.techId) : null;
    techSubtitle.textContent = activeTechName
      ? `Current Era: ${curEra.name} • Unlocked ${unlockedSet.size}/${CIV_TECHS.length} • Researching: ${activeTechName} (${progressPct}%)`
      : `Current Era: ${curEra.name} • Unlocked ${unlockedSet.size}/${CIV_TECHS.length} • Click an available technology to begin research`;

    techBody.replaceChildren();

    for (let eIdx = 0; eIdx < CIV_ERAS.length; eIdx++) {
      const era = CIV_ERAS[eIdx];
      const eraTechs = CIV_TECHS.filter((t) => t.eraId === era.id);
      const unlockedInEra = countUnlockedInEra(unlockedSet, era.id);

      const sec = document.createElement('section');
      sec.className = 'civ-era-section';
      if (eIdx === eraIdx) sec.classList.add('is-current');
      else if (eIdx > eraIdx) sec.classList.add('is-future');

      const head = document.createElement('div');
      head.className = 'civ-era-head';

      const headLeft = document.createElement('div');
      headLeft.className = 'civ-era-head-left';
      const numEl = document.createElement('span');
      numEl.className = 'civ-era-num';
      numEl.textContent = `Era ${eIdx + 1}`;
      const nameEl = document.createElement('span');
      nameEl.className = 'civ-era-name';
      nameEl.textContent = era.name;
      const yearEl = document.createElement('span');
      yearEl.className = 'civ-era-year';
      yearEl.textContent = formatEraYear(era.startYear);
      headLeft.append(numEl, nameEl, yearEl);

      const countEl = document.createElement('span');
      countEl.className = 'civ-era-count';
      countEl.textContent = `${unlockedInEra} / ${eraTechs.length} unlocked`;
      head.append(headLeft, countEl);

      const grid = document.createElement('div');
      grid.className = 'civ-tech-grid';

      for (let ti = 0; ti < eraTechs.length; ti++) {
        const tech = eraTechs[ti];
        const isUnlocked = unlockedSet.has(tech.id);
        const isResearching = activeRes?.techId === tech.id;
        const isEligible = !isUnlocked && !isResearching && canResearchCivTech(tech.id, unlockedSet, eraIdx);
        const status = isUnlocked
          ? 'unlocked'
          : isResearching
            ? 'researching'
            : isEligible
              ? 'available'
              : 'locked';

        const card = document.createElement(status === 'available' ? 'button' : 'div');
        if (card.tagName === 'BUTTON') /** @type {HTMLButtonElement} */ (card).type = 'button';
        card.className = `civ-tech-card status-${status}`;
        card.dataset.techId = tech.id;

        const top = document.createElement('div');
        top.className = 'civ-tech-card-top';
        const catEl = document.createElement('span');
        catEl.className = 'civ-tech-cat';
        catEl.textContent = tech.category;
        const stEl = document.createElement('span');
        stEl.className = 'civ-tech-status';
        stEl.textContent = status === 'unlocked'
          ? '✓ Unlocked'
          : status === 'researching'
            ? `Researching ${progressPct}%`
            : status === 'available'
              ? 'Available'
              : 'Locked';
        top.append(catEl, stEl);

        const tName = document.createElement('div');
        tName.className = 'civ-tech-name';
        tName.textContent = tech.name;

        const tDesc = document.createElement('div');
        tDesc.className = 'civ-tech-desc';
        tDesc.textContent = tech.desc;

        const unlockedUnits = UNITS_BY_TECH_REQ.get(tech.id) || [];
        const unlockedBlds = BUILDINGS_BY_TECH_REQ.get(tech.id) || [];
        const hasMountedUnlock = unlockedUnits.some((u) => isUnitDefMounted(u))
          || /cavalry|chariot|stirrup|knight|dragoon|mounted|horse|hover/i.test(`${tech.id} ${tech.name}`);
        const hasFirearmsUnlock = unlockedUnits.some((u) => isUnitDefFirearms(u))
          || /powder|musket|rifle|sniper|firearm|gun|flintlock|breech|railgun|ballistic/i.test(`${tech.id} ${tech.name}`);

        const tooltipParts = [`${tech.name} (${era.name})`];
        if (unlockedUnits.length > 0) {
          tooltipParts.push(
            `Unlocks units: ${unlockedUnits.map((u) => {
              const t = [];
              if (isUnitDefMounted(u)) t.push('Mounted');
              if (isUnitDefFirearms(u)) t.push('Firearms');
              return t.length ? `${u.name} [${t.join('/')}]` : u.name;
            }).join(', ')}`,
          );
        }
        if (unlockedBlds.length > 0) {
          tooltipParts.push(`Unlocks buildings: ${unlockedBlds.map((b) => b.name).join(', ')}`);
        }
        if (Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          tooltipParts.push(`Prereqs: ${tech.prereqs.map((pid) => TECH_BY_ID[pid]?.name || pid).join(', ')}`);
        }
        card.title = tooltipParts.join(' • ');

        card.append(top, tName, tDesc);

        if (hasMountedUnlock || hasFirearmsUnlock || unlockedUnits.length > 0 || unlockedBlds.length > 0) {
          const unlockWrap = document.createElement('div');
          unlockWrap.className = 'civ-tech-unlocks';

          if (hasMountedUnlock || hasFirearmsUnlock) {
            const bRow = document.createElement('div');
            bRow.className = 'civ-tech-badges';
            if (hasMountedUnlock) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              bRow.appendChild(mb);
            }
            if (hasFirearmsUnlock) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              bRow.appendChild(fb);
            }
            unlockWrap.appendChild(bRow);
          }

          const unlockNames = [
            ...unlockedUnits.map((u) => u.name),
            ...unlockedBlds.map((b) => b.name),
          ];
          if (unlockNames.length > 0) {
            const uLine = document.createElement('div');
            uLine.className = 'civ-tech-unlock-list';
            uLine.textContent = `Unlocks: ${unlockNames.join(', ')}`;
            unlockWrap.appendChild(uLine);
          }
          card.appendChild(unlockWrap);
        }

        if (status === 'researching') {
          const bar = document.createElement('div');
          bar.className = 'civ-tech-progress';
          const fill = document.createElement('div');
          fill.className = 'civ-tech-progress-fill';
          fill.style.width = `${progressPct}%`;
          bar.appendChild(fill);
          card.appendChild(bar);
        }

        if (status === 'locked' && Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          const missing = tech.prereqs
            .filter((pid) => !unlockedSet.has(pid))
            .map((pid) => TECH_BY_ID[pid]?.name || pid);
          if (missing.length > 0) {
            const pre = document.createElement('div');
            pre.className = 'civ-tech-prereq';
            pre.textContent = `Requires: ${missing.join(', ')}`;
            card.appendChild(pre);
          }
        }

        const costRow = document.createElement('div');
        costRow.className = 'civ-tech-cost-row';
        costRow.textContent = formatCostCompact(tech.cost);
        card.appendChild(costRow);

        if (status === 'available') {
          card.addEventListener('click', () => {
            const fn = currentGame?.civResearch;
            if (typeof fn !== 'function') return;
            const res = fn.call(currentGame, tech.id);
            if (res && res.ok !== false) {
              playCivSfx('select');
              lastTechSignature = '';
              update();
            }
          });
        }

        grid.appendChild(card);
      }

      sec.append(head, grid);
      techBody.appendChild(sec);
    }
  }

  function renderDiplomacyModal() {
    if (!diploModalOpen) return;
    const state = currentGame?.state;
    const faction = getPlayerFaction();
    const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
    const rivals = factions.filter((f) => f && f.id !== PLAYER_FACTION_ID && !f.isPlayer);
    const victory = computeVictoryPaths(state, faction);

    const pStock = faction?.stockpile || {};
    const rivalSig = rivals
      .map((r) => {
        const rel = readDiplomacyRelation(state, r);
        return `${r.id}:${r.eraIndex ?? 0}:${rel.status}:${rel.score}:${rel.tradePact ? 1 : 0}`;
      })
      .join(',') + `|${Math.floor(pStock.gold || 0)}:${Math.floor(pStock.food || 0)}:${Math.floor(pStock.wood || 0)}`;
    const vicSig = `${victory.winnerId ?? ''}|${victory.paths.map((p) => `${p.id}:${p.pct}`).join(',')}`;
    const sig = `${vicSig}||${rivalSig}`;
    if (sig === lastDiploSignature) return;
    lastDiploSignature = sig;

    diploBody.replaceChildren();

    // Winner celebration banner
    if (victory.winnerId != null) {
      const banner = document.createElement('div');
      banner.className = 'civ-victory-banner';
      const vLabel = victory.victoryType ? ` via ${capitalize(String(victory.victoryType))} Victory` : '';
      banner.textContent = `🏆 ${victory.winnerName} has achieved Victory${vLabel}!`;
      diploBody.appendChild(banner);
    }

    // 4 Victory Paths section
    const vicSec = document.createElement('section');
    const vicHeading = document.createElement('h3');
    vicHeading.className = 'civ-section-title';
    vicHeading.textContent = 'Victory Progress (5 Paths)';
    const vicGrid = document.createElement('div');
    vicGrid.className = 'civ-victory-grid';

    for (let i = 0; i < victory.paths.length; i++) {
      const p = victory.paths[i];
      const card = document.createElement('div');
      card.className = 'civ-victory-card';
      card.dataset.victoryPath = p.id;

      const top = document.createElement('div');
      top.className = 'civ-victory-card-top';
      const nm = document.createElement('span');
      nm.textContent = p.name;
      const pctEl = document.createElement('span');
      pctEl.className = 'civ-victory-pct';
      pctEl.textContent = `${p.pct}%`;
      top.append(nm, pctEl);

      const bar = document.createElement('div');
      bar.className = 'civ-victory-bar';
      const fill = document.createElement('div');
      fill.className = `civ-victory-fill${p.pct >= 100 ? ' done' : ''}`;
      fill.style.width = `${p.pct}%`;
      bar.appendChild(fill);

      const sub = document.createElement('div');
      sub.className = 'civ-victory-sub';
      sub.textContent = p.sub;

      card.append(top, bar, sub);
      vicGrid.appendChild(card);
    }
    vicSec.append(vicHeading, vicGrid);
    diploBody.appendChild(vicSec);

    // Rival Civilizations Diplomacy section
    const dipSec = document.createElement('section');
    const dipHeading = document.createElement('h3');
    dipHeading.className = 'civ-section-title';
    dipHeading.textContent = 'Rival Civilizations & Treaties';
    const dipList = document.createElement('div');
    dipList.className = 'civ-diplo-list';

    if (rivals.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-sel-hint';
      empty.textContent = 'No rival civilizations detected on this map.';
      dipList.appendChild(empty);
    } else {
      for (let i = 0; i < rivals.length; i++) {
        const rival = rivals[i];
        const rel = readDiplomacyRelation(state, rival);
        const rEra = CIV_ERAS[Number(rival.eraIndex) || 0] || CIV_ERAS[0];

        const card = document.createElement('div');
        card.className = 'civ-diplo-card';
        card.dataset.factionId = String(rival.id);

        const info = document.createElement('div');
        info.className = 'civ-diplo-info';
        const swatch = document.createElement('span');
        swatch.className = 'civ-diplo-swatch';
        swatch.style.background = getFactionBadgeMeta(rival.id, rival.color).color;
        const nameWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'civ-diplo-name';
        nameEl.textContent = rival.name || `Rival #${rival.id}`;
        const eraEl = document.createElement('div');
        eraEl.className = 'civ-diplo-era';
        eraEl.textContent = rEra.name;
        nameWrap.append(nameEl, eraEl);
        info.append(swatch, nameWrap);

        const badges = document.createElement('div');
        badges.className = 'civ-diplo-badges';
        const stateBadge = document.createElement('span');
        stateBadge.className = `civ-diplo-state state-${rel.status}`;
        stateBadge.textContent = rel.status === 'alliance' ? 'Ally' : capitalize(rel.status);
        badges.appendChild(stateBadge);

        const scoreBadge = document.createElement('span');
        scoreBadge.className = `civ-diplo-score ${rel.score > 0 ? 'is-pos' : rel.score < 0 ? 'is-neg' : ''}`;
        scoreBadge.textContent = `Rel: ${rel.score > 0 ? '+' : ''}${rel.score}`;
        badges.appendChild(scoreBadge);

        if (rel.tradePact) {
          const tradeBadge = document.createElement('span');
          tradeBadge.className = 'civ-trade-badge';
          tradeBadge.textContent = '🤝 Trade Pact';
          badges.appendChild(tradeBadge);
        }

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'civ-diplo-actions-wrap';

        const actions = document.createElement('div');
        actions.className = 'civ-diplo-actions';

        const makeActionBtn = (label, onClick, disabled = false, dataset = null) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'civ-rts-btn';
          btn.textContent = label;
          btn.disabled = disabled;
          if (dataset) Object.assign(btn.dataset, dataset);
          btn.addEventListener('click', () => {
            onClick();
            playCivSfx('select');
            lastDiploSignature = '';
            update();
          });
          return btn;
        };

        const canDispatch = typeof currentGame?.dispatch === 'function';
        const canSetDiplo = canDispatch || typeof currentGame?.civSetDiplomacy === 'function';
        const canToggleTrade = typeof currentGame?.civToggleTradePact === 'function';
        const canSendTribute = canDispatch || typeof currentGame?.civSendTribute === 'function';

        const setDiploState = (nextState) => {
          if (canDispatch) {
            currentGame.dispatch('civSetDiplomacy', {
              factionA: PLAYER_FACTION_ID,
              factionB: rival.id,
              factionId: PLAYER_FACTION_ID,
              targetFactionId: rival.id,
              stance: nextState,
              state: nextState,
            });
          } else {
            currentGame?.civSetDiplomacy?.(PLAYER_FACTION_ID, rival.id, nextState);
          }
        };

        const sendTribute = (resource, amount = 100) => {
          if (canDispatch) {
            currentGame.dispatch('civSendTribute', {
              fromFactionId: PLAYER_FACTION_ID,
              toFactionId: rival.id,
              resource,
              amount,
            });
          } else {
            currentGame?.civSendTribute?.(PLAYER_FACTION_ID, rival.id, resource, amount);
          }
        };

        actions.append(
          makeActionBtn('Declare War', () => setDiploState('war'), !canSetDiplo || rel.status === 'war', { diploAction: 'war' }),
          makeActionBtn('Make Peace', () => setDiploState('peace'), !canSetDiplo || rel.status === 'peace', { diploAction: 'peace' }),
          makeActionBtn('Ally', () => setDiploState('alliance'), !canSetDiplo || rel.status === 'alliance', { diploAction: 'ally' }),
          makeActionBtn(
            rel.tradePact ? 'End Trade Pact' : 'Toggle Trade Pact',
            () => currentGame?.civToggleTradePact?.(PLAYER_FACTION_ID, rival.id),
            !canToggleTrade || rel.status === 'war',
          ),
        );

        const tributeRow = document.createElement('div');
        tributeRow.className = 'civ-tribute-row';
        const tLabel = document.createElement('span');
        tLabel.className = 'civ-tribute-label';
        tLabel.textContent = 'Tribute:';
        tributeRow.appendChild(tLabel);

        const tributeDefs = [
          ['gold', '🪙 Send 100 Gold'],
          ['food', '🌾 Send 100 Food'],
          ['wood', '🪵 Send 100 Wood'],
        ];
        for (const [resId, lbl] of tributeDefs) {
          const hasEnough = (Number(pStock[resId]) || 0) >= 100;
          tributeRow.appendChild(
            makeActionBtn(lbl, () => sendTribute(resId, 100), !canSendTribute || !hasEnough, { tributeResource: resId }),
          );
        }

        actionsWrap.append(actions, tributeRow);
        card.append(info, badges, actionsWrap);
        dipList.appendChild(card);
      }
    }

    dipSec.append(dipHeading, dipList);
    diploBody.appendChild(dipSec);
  }

  function renderWarStatsModal() {
    if (!warStatsModalOpen) return;
    const state = currentGame?.state;
    const snapshot = typeof warStatsMod?.getWarStatsSnapshot === 'function'
      ? warStatsMod.getWarStatsSnapshot(state)
      : readWarStatsFallback(state);
    const factions = Array.isArray(snapshot?.factions) ? snapshot.factions : [];

    const sig = factions.map((f) => {
      const clsSig = WAR_UNIT_CLASSES.map((c) => Number(f.killsByClass?.[c.id]) || 0).join(',');
      return `${f.factionId}:${f.kills}:${f.deaths}:${Math.round(f.damageDealt)}:${Math.round(f.healingDone)}:${Math.round(f.attritionBlocked)}:${f.buildingsCaptured}:${clsSig}`;
    }).join('|');
    if (sig === lastWarStatsSignature) return;
    lastWarStatsSignature = sig;

    warStatsBody.replaceChildren();

    const hasAnyActivity = factions.some((f) => (
      (Number(f.kills) || 0) > 0
      || (Number(f.deaths) || 0) > 0
      || (Number(f.damageDealt) || 0) > 0
      || (Number(f.healingDone) || 0) > 0
      || (Number(f.attritionBlocked) || 0) > 0
      || (Number(f.buildingsCaptured) || 0) > 0
    ));

    if (!hasAnyActivity) {
      const empty = document.createElement('div');
      empty.className = 'civ-war-empty';
      empty.textContent = 'No battle telemetry recorded yet. Engage enemy forces or launch ⚔️ 500v500 War to track live combat stats.';
      warStatsBody.appendChild(empty);
      return;
    }

    // 1. Per-Faction Battle Summary Cards
    const facSec = document.createElement('section');
    const facHeading = document.createElement('h3');
    facHeading.className = 'civ-section-title';
    facHeading.textContent = 'Faction Battle Summary';
    const facGrid = document.createElement('div');
    facGrid.className = 'civ-war-factions-grid';

    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      const kills = Math.round(Number(f.kills) || 0);
      const deaths = Math.round(Number(f.deaths) || 0);
      const kd = deaths > 0 ? (kills / deaths).toFixed(2) : (kills > 0 ? `${kills}.00` : '0.00');

      const card = document.createElement('div');
      card.className = 'civ-war-faction-card';
      card.dataset.factionId = String(f.factionId);

      const head = document.createElement('div');
      head.className = 'civ-war-faction-head';
      const titleLeft = document.createElement('div');
      titleLeft.className = 'civ-diplo-info';
      const swatch = document.createElement('span');
      swatch.className = 'civ-diplo-swatch';
      swatch.style.background = getFactionBadgeMeta(f.factionId, f.color).color;
      const nameEl = document.createElement('span');
      nameEl.className = 'civ-diplo-name';
      nameEl.textContent = f.name || `Faction #${f.factionId}`;
      titleLeft.append(swatch, nameEl);

      const kdBadge = document.createElement('span');
      kdBadge.className = 'civ-war-kd-badge';
      kdBadge.textContent = `K/D ${kd}`;
      head.append(titleLeft, kdBadge);

      const metrics = document.createElement('div');
      metrics.className = 'civ-war-metrics-grid';
      const metricDefs = [
        ['Kills', kills.toLocaleString()],
        ['Deaths', deaths.toLocaleString()],
        ['Damage Dealt', Math.round(Number(f.damageDealt) || 0).toLocaleString()],
        ['Healing Done', Math.round(Number(f.healingDone) || 0).toLocaleString()],
        ['Attrition Blocked', Math.round(Number(f.attritionBlocked) || 0).toLocaleString()],
        ['Cities Captured', Math.round(Number(f.buildingsCaptured) || 0).toLocaleString()],
      ];
      for (let m = 0; m < metricDefs.length; m++) {
        const [lbl, val] = metricDefs[m];
        const cell = document.createElement('div');
        cell.className = 'civ-war-metric';
        const lEl = document.createElement('span');
        lEl.className = 'civ-war-metric-k';
        lEl.textContent = lbl;
        const vEl = document.createElement('span');
        vEl.className = 'civ-war-metric-v';
        vEl.textContent = val;
        cell.append(lEl, vEl);
        metrics.appendChild(cell);
      }

      card.append(head, metrics);
      facGrid.appendChild(card);
    }

    facSec.append(facHeading, facGrid);
    warStatsBody.appendChild(facSec);

    // 2. Kills by Unit Class Breakdown
    const clsSec = document.createElement('section');
    const clsHeading = document.createElement('h3');
    clsHeading.className = 'civ-section-title';
    clsHeading.textContent = 'Kills by Unit Class';
    const clsList = document.createElement('div');
    clsList.className = 'civ-war-class-list';

    let maxClassKills = 1;
    for (let c = 0; c < WAR_UNIT_CLASSES.length; c++) {
      const cid = WAR_UNIT_CLASSES[c].id;
      let sum = 0;
      for (let i = 0; i < factions.length; i++) {
        sum += Number(factions[i].killsByClass?.[cid]) || 0;
      }
      if (sum > maxClassKills) maxClassKills = sum;
    }

    for (let c = 0; c < WAR_UNIT_CLASSES.length; c++) {
      const cls = WAR_UNIT_CLASSES[c];
      const row = document.createElement('div');
      row.className = 'civ-war-class-row';
      row.dataset.unitClass = cls.id;

      let totalForClass = 0;
      const perFactionCounts = factions.map((f) => {
        const cnt = Math.round(Number(f.killsByClass?.[cls.id]) || 0);
        totalForClass += cnt;
        return { faction: f, count: cnt };
      });

      const top = document.createElement('div');
      top.className = 'civ-war-class-top';
      const lbl = document.createElement('span');
      lbl.className = 'civ-war-class-name';
      lbl.textContent = cls.label;

      const right = document.createElement('div');
      right.className = 'civ-war-class-counts';
      for (let i = 0; i < perFactionCounts.length; i++) {
        const { faction, count } = perFactionCounts[i];
        const pill = document.createElement('span');
        pill.className = 'civ-war-class-pill';
        pill.style.borderColor = faction.color || '#94a3b8';
        pill.textContent = `${faction.name || `F${faction.factionId}`}: ${count}`;
        right.appendChild(pill);
      }
      const totEl = document.createElement('span');
      totEl.className = 'civ-war-class-total';
      totEl.textContent = `${totalForClass} total`;
      right.appendChild(totEl);
      top.append(lbl, right);

      const bar = document.createElement('div');
      bar.className = 'civ-war-class-bar';
      for (let i = 0; i < perFactionCounts.length; i++) {
        const { faction, count } = perFactionCounts[i];
        if (count <= 0) continue;
        const seg = document.createElement('div');
        seg.className = 'civ-war-class-fill';
        seg.style.width = `${((count / maxClassKills) * 100).toFixed(1)}%`;
        seg.style.background = faction.color || '#e0a12b';
        bar.appendChild(seg);
      }

      row.append(top, bar);
      clsList.appendChild(row);
    }

    clsSec.append(clsHeading, clsList);
    warStatsBody.appendChild(clsSec);
  }

  function update() {
    const state = currentGame?.state;
    const active = Boolean(state?.settings?.civRtsMode);
    const inCampaign = !!currentGame?.state?.history10k?.enabled;
    root.hidden = !active;
    root.classList.toggle('is-campaign', inCampaign);
    // In the campaign the campaign HUD already shows resources/pop/military/era/research.
    topbar.hidden = inCampaign;
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.toggle('civ-rts-active', active);
    }

    if (!active) {
      if (techModalOpen) closeTechTree();
      if (diploModalOpen) closeDiplomacy();
      if (warStatsModalOpen) closeWarStats();
      if (skirmishModalOpen) closeSkirmish();
      if (objectivesModalOpen) closeObjectives();
      if (victorySummaryModalOpen) closeVictorySummary();
      if (chronicleOpen) { chronicleOpen = false; chroniclePopover.hidden = true; }
      closeCivModelViewer();
      return;
    }

    drainSfxQueue(state);
    // Campaign: harvest a selection placed directly on state
    // (state.civSelectedUnitIds / unit.selected) BEFORE the controller
    // sync overwrites it from its own internal list. When present it
    // drives the campaign selection panel (see renderSelectionPanel);
    // the controller sync is skipped so the harvested ids survive.
    campaignExternalSelIds = [];
    if (inCampaign && state) {
      const pfId = (Array.isArray(state.civFactions)
        ? state.civFactions.find((f) => f && f.isPlayer)?.id
        : undefined) ?? PLAYER_FACTION_ID;
      const aliveById = new Map();
      const stateUnits = Array.isArray(state.civUnits) ? state.civUnits : [];
      for (let i = 0; i < stateUnits.length; i++) {
        const u = stateUnits[i];
        if (!u || u.action === 'dead') continue;
        if (u.factionId === pfId || u.factionId === PLAYER_FACTION_ID) aliveById.set(u.id, u);
      }
      const seen = new Set();
      const harvested = [];
      const pushAlive = (id) => {
        if (seen.has(id) || !aliveById.has(id)) return;
        seen.add(id);
        harvested.push(id);
      };
      if (Array.isArray(state.civSelectedUnitIds)) {
        for (let i = 0; i < state.civSelectedUnitIds.length; i++) pushAlive(state.civSelectedUnitIds[i]);
      }
      for (let i = 0; i < stateUnits.length; i++) {
        const u = stateUnits[i];
        if (u && u.selected) pushAlive(u.id);
      }
      campaignExternalSelIds = harvested;
    }
    if (campaignExternalSelIds.length === 0) {
      rtsController?.syncSelection?.();
    }

    const faction = getPlayerFaction();
    const stockpile = faction?.stockpile || {};

    // 1. Update resource stockpile pills
    for (let i = 0; i < CIV_RESOURCES.length; i++) {
      const res = CIV_RESOURCES[i];
      const elVal = resValEls[res.id];
      if (elVal) {
        elVal.textContent = String(Math.floor(Number(stockpile[res.id]) || 0));
      }
    }

    // 2. Pop, Era, 24h Day/Night clock, Transit Riders
    const { pop, popCap } = computePlayerPop(state, faction);
    popPill.textContent = `👥 ${pop}/${popCap}`;

    const eraIdx = Number(faction?.eraIndex) || 0;
    const curEra = CIV_ERAS[eraIdx] || CIV_ERAS[0];
    eraPill.textContent = curEra.name;

    const hour = getDayHour(state);
    const phase = getDayPhase(state);
    clockPill.dataset.phase = phase;
    clockPill.textContent = `${PHASE_ICON[phase] || '☀️'} ${formatClockTime(hour)} ${PHASE_LABEL[phase] || ''}`;

    const riders = Number(state?.civStats?.transitBoardings) || 0;
    const deliveries = Number(state?.civStats?.transitDeliveries) || 0;
    transitPill.textContent = `🚌 ${riders} • 📦 ${deliveries}`;

    // Unified fleet & unit counters (SplineNet + legacy vehicles + CivRTS units)
    const splineVehs = Array.isArray(state?.splineNet?.vehicles) ? state.splineNet.vehicles : [];
    const tileVehs = Array.isArray(state?.vehicles) ? state.vehicles : [];
    let activeTrains = 0;
    let activeRoadVehs = 0;
    let activePlanes = 0;
    let activeShips = 0;
    for (let i = 0; i < splineVehs.length; i++) {
      const sv = splineVehs[i];
      if (!sv) continue;
      if (sv.kind === 'air' || sv.vehicleType === 'plane' || sv.vehicleType === 'cargo_plane') activePlanes++;
      else if (sv.kind === 'naval' || sv.kind === 'water' || sv.vehicleType === 'ship' || sv.vehicleType === 'cargo_ship') activeShips++;
      else if (sv.kind === 'rail' || sv.vehicleType === 'train') activeTrains++;
      else activeRoadVehs++;
    }
    for (let i = 0; i < tileVehs.length; i++) {
      const tv = tileVehs[i];
      if (!tv) continue;
      if (tv.type === 'air') activePlanes++;
      else if (tv.type === 'water') activeShips++;
      else if (tv.type === 'rail') activeTrains++;
      else if (tv.type === 'road') activeRoadVehs++;
    }
    const unifiedCrafts = Array.isArray(state?.civRts?.unifiedCrafts) ? state.civRts.unifiedCrafts : [];
    for (let i = 0; i < unifiedCrafts.length; i++) {
      const c = unifiedCrafts[i];
      if (!c) continue;
      if (c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet') activePlanes++;
      else activeShips++;
    }

    // 3. Idle Villager button & Live Battle Strength Tracker
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let idleCount = 0;
    let playerChariots = 0;
    let playerUnits = 0;
    let playerVillagers = 0;
    let playerSoldiers = 0;
    /** @type {Map<number, number>} */
    const milByFaction = new Map();
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.action === 'dead') continue;
      const uDef = UNIT_BY_ID[u.typeId];
      const uRole = u.role || uDef?.role;
      const uClass = u.unitClass || uDef?.unitClass;
      const uAnim = u.animProfile || uDef?.animProfile;
      if (uRole === 'air_ai' || uClass === 'air' || uAnim === 'aircraft' || uAnim === 'bomber') {
        activePlanes++;
      } else if (uRole === 'naval' || uClass === 'naval' || uAnim === 'naval_oar' || uAnim === 'naval_sail' || uAnim === 'naval_steel') {
        activeShips++;
      }
      if (u.factionId === PLAYER_FACTION_ID) {
        playerUnits++;
        if (uRole === 'civilian') playerVillagers++;
        else playerSoldiers++;
        if (u.typeId === 'war_chariot' || u.animProfile === 'chariot') {
          playerChariots++;
        }
        if (u.typeId === 'villager' && u.action === 'idle') {
          idleCount++;
        }
      }
      if (isMilitaryUnit(u)) {
        const fid = Number(u.factionId) || 0;
        milByFaction.set(fid, (milByFaction.get(fid) || 0) + 1);
      }
    }
    fleetPill.textContent = `🚆 ${activeTrains} · 🚌 ${activeRoadVehs} · ✈️ ${activePlanes} · 🚢 ${activeShips} · 🛞 ${playerChariots}/${playerUnits}`;
    trainCountEl.textContent = `🚆 Trains: ${activeTrains}`;
    roadVehCountEl.textContent = `🚌 Bus/Truck/Car: ${activeRoadVehs}`;
    planeCountEl.textContent = `✈️ Planes: ${activePlanes}`;
    shipCountEl.textContent = `🚢 Ships: ${activeShips}`;
    unitCountEl.textContent = `🛞 Chariots: ${playerChariots} · ⚔️ Units: ${playerUnits}`;

    const activeMilFactions = Array.from(milByFaction.entries()).filter(([, cnt]) => cnt > 0);
    if (activeMilFactions.length >= 2) {
      battlePill.hidden = false;
      if (activeMilFactions.length === 2) {
        const blueCount = milByFaction.get(PLAYER_FACTION_ID) || 0;
        const rival = activeMilFactions.find(([fid]) => fid !== PLAYER_FACTION_ID);
        const rivalMeta = getFactionBadgeMeta(rival?.[0] ?? 2);
        battlePill.textContent = `🔵 ${blueCount} vs ${rivalMeta.badge} ${rival?.[1] || 0}`;
      } else {
        battlePill.textContent = activeMilFactions
          .sort((a, b) => a[0] - b[0])
          .map(([fid, cnt]) => `${getFactionBadgeMeta(fid).badge} ${cnt}`)
          .join(' · ');
      }
    } else {
      battlePill.hidden = true;
    }
    idleBadge.textContent = String(idleCount);
    idleBtn.classList.toggle('has-idle', idleCount > 0);
    idleBtn.disabled = idleCount === 0;

    // 4. Tech Tree button active research label
    const activeRes = faction?.activeResearch || null;
    if (activeRes && activeRes.techId) {
      const pct = activeRes.required > 0
        ? Math.min(100, Math.round(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
        : 0;
      const tName = TECH_BY_ID[activeRes.techId]?.name || activeRes.techId;
      techBtn.textContent = `🔬 ${tName} ${pct}%`;
    } else {
      techBtn.textContent = '🔬 Tech Tree';
    }

    // 5. Advance Era button
    const nextEra = CIV_ERAS[eraIdx + 1] || null;
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);
    if (!nextEra) {
      eraAdvBtn.textContent = '✨ Max Era';
      eraAdvBtn.disabled = true;
      eraAdvBtn.title = 'You have reached the AI & Singularity Age';
    } else {
      const reqTechCount = Number(nextEra.requiredTechs) || 0;
      const eraTechsDone = countUnlockedInEra(unlockedSet, curEra.id);
      const techsOk = eraTechsDone >= reqTechCount;
      const affordOk = canAfford(stockpile, nextEra.advanceCost);
      eraAdvBtn.textContent = `⬆️ ${nextEra.name}`;
      eraAdvBtn.disabled = !(techsOk && affordOk);
      eraAdvBtn.title = `Advance to ${nextEra.name} — Cost: ${formatCostCompact(nextEra.advanceCost)} (Era techs: ${eraTechsDone}/${reqTechCount})`;
    }

    // 6. Build palette buttons & Unified Transit/Civ tab visibility
    const pendingBuild = rtsController?.getSelection?.()?.pendingBuildTypeId || null;
    const armedSplineKind = splineBuildTool?.isArmed?.() ? splineBuildTool.getKind?.() : null;
    const armedSplineBridge = Boolean(splineBuildTool?.isArmed?.() && typeof splineBuildTool.isBridge === 'function' && splineBuildTool.isBridge());
    splineRoadBtn.classList.toggle('is-active', armedSplineKind === 'road' && !armedSplineBridge);
    splineRailBtn.classList.toggle('is-active', armedSplineKind === 'rail' && !armedSplineBridge);
    uBuildRoadBtn.classList.toggle('is-active', armedSplineKind === 'road' && !armedSplineBridge);
    uBuildRailBtn.classList.toggle('is-active', armedSplineKind === 'rail' && !armedSplineBridge);
    uBuildBridgeBtn.classList.toggle('is-active', armedSplineBridge);
    uBuildGatehouseBtn.classList.toggle('is-active', pendingBuild === 'gatehouse');
    uBuildStructuresBtn.classList.toggle('is-active', activeUnifiedTab === 'civ');
    uWondersBtn.classList.toggle('is-active', activeUnifiedTab === 'wonders');
    uTechBtn.classList.toggle('is-active', techModalOpen);

    // Filter unified action buttons by active tab
    const actionBtns = unifiedActionsRow.children;
    for (let i = 0; i < actionBtns.length; i++) {
      const ab = actionBtns[i];
      const grp = ab.dataset.unifiedGroup;
      ab.hidden = activeUnifiedTab !== 'all' && grp !== activeUnifiedTab;
    }

    // Spline road/rail quick buttons in buildGrid
    const showTransitInGrid = activeUnifiedTab === 'all' || activeUnifiedTab === 'transit';
    splineRoadBtn.hidden = !showTransitInGrid;
    splineRailBtn.hidden = !showTransitInGrid;

    // Singularity campaign: transport is the tile network (carts, roads, rail from the main toolbar), so the free-form
    // spline sandbox ('spawn a train / plane / ship') and its counters are hidden; military actions show up once the
    // building that trains them belongs to your era, and era-locked buildings are not listed.
    cmdbar.classList.toggle('is-campaign', inCampaign);
    // Frame material for the campaign split panels follows the player
    // faction era exactly like the campaign top bar's ctb-theme-* classes:
    // eras 0-1 wood/rope, 2-3 riveted iron, 4+ sci-fi glass.
    const campTheme = eraIdx <= 1 ? 'wood' : eraIdx <= 3 ? 'iron' : 'glass';
    const shudTheme = eraIdx === 0
      ? 'wood'
      : eraIdx <= 2
        ? 'stone'
        : eraIdx === 3
          ? 'iron'
          : eraIdx === 4
            ? 'brass'
            : eraIdx <= 6
              ? 'steel'
              : 'glass';
    for (const panelEl of [buildSection, selSection]) {
      panelEl.classList.toggle('ctb-theme-wood', campTheme === 'wood');
      panelEl.classList.toggle('ctb-theme-iron', campTheme === 'iron');
      panelEl.classList.toggle('ctb-theme-glass', campTheme === 'glass');
    }
    selSection.dataset.shudTheme = shudTheme;
    cmdbar.dataset.campaignTheme = campTheme;
    if (inCampaign) {
      buildTitle.textContent = 'Civilization';
      unitCountEl.textContent = `Villagers ${playerVillagers} · Soldiers ${playerSoldiers}`;
      for (const el of [trainCountEl, roadVehCountEl, planeCountEl, shipCountEl]) el.hidden = true;
      for (let i = 0; i < actionBtns.length; i++) if (actionBtns[i].dataset.unifiedGroup === 'transit') actionBtns[i].hidden = true;
      splineRoadBtn.hidden = true;
      splineRailBtn.hidden = true;
      const transitTab = unifiedTabBtns.get('transit');
      if (transitTab) transitTab.hidden = true;
      const eraOkFor = (id) => {
        const def = HUD_BUILDING_BY_ID[id] || BUILDING_BY_ID[id];
        return !def || eraIdx >= (ERA_BY_ID[def.eraId]?.index ?? 0);
      };
      if (!eraOkFor('chariot_stable')) uTrainChariotBtn.hidden = true;
      if (!eraOkFor('barracks')) uTrainInfantryBtn.hidden = true;
      if (!eraOkFor('archery_range')) uTrainArchersBtn.hidden = true;
      if (!eraOkFor('gatehouse')) uBuildGatehouseBtn.hidden = true;
    }
    cancelBuildBtn.hidden = !pendingBuild && !armedSplineKind;
    if (inCampaign) {
      // Hide campaign build tabs with no era-available buildings, and fall
      // back to the first non-empty tab when the active one empties out.
      const campCounts = {};
      for (let i = 0; i < HUD_BUILDINGS.length; i++) {
        const b = HUD_BUILDINGS[i];
        if (eraIdx < (ERA_BY_ID[b.eraId]?.index ?? 0)) continue;
        const cat = campaignBuildCategoryFor(b);
        campCounts[cat] = (campCounts[cat] || 0) + 1;
      }
      if (!campCounts[activeCampaignBuildTab]) {
        const firstNonEmpty = CAMPAIGN_BUILD_TABS.find((t) => campCounts[t.id] > 0);
        if (firstNonEmpty) activeCampaignBuildTab = firstNonEmpty.id;
      }
      for (const [tabId, tabBtn] of campaignBuildTabBtns.entries()) {
        tabBtn.hidden = !campCounts[tabId];
        const on = tabId === activeCampaignBuildTab;
        tabBtn.classList.toggle('is-active', on);
        tabBtn.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
    for (let i = 0; i < HUD_BUILDINGS.length; i++) {
      const b = HUD_BUILDINGS[i];
      const btn = buildBtns.get(b.id);
      if (!btn) continue;
      const reqEraIdx = ERA_BY_ID[b.eraId]?.index ?? 0;
      const eraOk = eraIdx >= reqEraIdx;
      const techOk = !b.techReq || unlockedSet.has(b.techReq);
      const affordOk = canAfford(stockpile, b.cost);
      const isWonder = isBuildingDefWonder(b);
      let tabOk = true;
      if (inCampaign) {
        const campCat = btn.dataset.campaignCategory || campaignBuildCategoryFor(b);
        tabOk = campCat === activeCampaignBuildTab;
      } else if (activeUnifiedTab === 'transit') tabOk = false;
      else if (activeUnifiedTab === 'wonders') tabOk = isWonder;
      else if (activeUnifiedTab === 'civ') tabOk = !isWonder;
      if (inCampaign) {
        btn.hidden = !tabOk || !eraOk;
      } else if (EXTRA_BUILDING_IDS.has(b.id)) {
        btn.hidden = !tabOk || !(eraOk && techOk);
      } else {
        btn.hidden = !tabOk;
      }
      const reqEraName = ERA_BY_ID[b.eraId]?.name || b.eraId;
      const reqTechName = b.techReq ? (TECH_BY_ID[b.techReq]?.name || b.techReq) : null;
      const trains = getBuildingTrainNames(b);
      const trainsNote = trains.length ? ` • Trains: ${trains.join(', ')}` : '';
      const wonderNote = isWonder
        ? ` • 🏛️ Wonder${Number(b.wonderPoints) > 0 ? ` (+${b.wonderPoints} WP)` : ''}${b.wonderBonus ? `: ${b.wonderBonus}` : ''}`
        : '';
      if (!eraOk) {
        btn.title = `${b.name}${wonderNote}${trainsNote} — Locked: Requires ${reqEraName}${reqTechName ? ` & Tech: ${reqTechName}` : ''}`;
      } else if (!techOk) {
        btn.title = `${b.name}${wonderNote}${trainsNote} — Locked: Research ${reqTechName}`;
      } else {
        btn.title = `${b.name}${wonderNote}${trainsNote} — ${b.desc}`;
      }
      btn.disabled = !(eraOk && techOk && affordOk);
      btn.classList.toggle('active', pendingBuild === b.id);
    }
    if (inCampaign) {
      // Pad the fixed 4x3 campaign build grid with dim recessed empty
      // slots up to twelve tiles (see buildEmptySlots creation above).
      let visibleBuildCount = 0;
      for (const btn of buildBtns.values()) {
        if (!btn.hidden) visibleBuildCount++;
      }
      const emptyNeeded = Math.max(0, 12 - visibleBuildCount);
      for (let i = 0; i < buildEmptySlots.length; i++) {
        buildEmptySlots[i].hidden = i >= emptyNeeded;
      }
    }

    // 7. Selection, Control Groups, Chronicle Ticker, Live Inspector & Train panel
    renderChroniclePopover(state);
    updateControlGroupStrip(state);
    renderSelectionPanel(state, faction);

    // 7b. Tactical Minimap
    minimap?.update?.(state);

    // 8. Auto-open Victory Summary once when match ends, and render open modals
    ensureCivVictoryModule();
    const victorySnap = readVictorySummarySnapshot(state);
    const isMatchOver = Boolean(victorySnap?.over || state?.civVictory);
    // Battle Lab (?battle=): the banner shows the result; keep the battlefield visible (summary still opens on demand)
    if (isMatchOver && !victorySummaryAutoOpened && !state?.civRts?.battleLab) {
      victorySummaryAutoOpened = true;
      openVictorySummary();
    } else if (!isMatchOver && victorySummaryAutoOpened) {
      victorySummaryAutoOpened = false;
    }

    if (techModalOpen) {
      renderTechTree();
    }
    if (diploModalOpen) {
      renderDiplomacyModal();
    }
    if (warStatsModalOpen) {
      renderWarStatsModal();
    }
    if (objectivesModalOpen) {
      renderObjectivesModal();
    }
    if (victorySummaryModalOpen) {
      renderVictorySummaryModal();
    }
  }

  function setGame(nextGame) {
    currentGame = nextGame || null;
    idleCycleIndex = 0;
    victorySummaryAutoOpened = false;
    lastSelSignature = '';
    lastTechSignature = '';
    lastDiploSignature = '';
    lastWarStatsSignature = '';
    lastObjectivesSignature = '';
    lastVictorySummarySignature = '';
    minimap?.setGame?.(currentGame, renderer);
    update();
  }

  function destroy() {
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('civ-rts-active');
    }
    minimap?.destroy?.();
    closeCivModelViewer();
    window.removeEventListener('keydown', onKeyDown, true);
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  const unifiedActionHandlers = {
    'build-road': () => uBuildRoadBtn.click(),
    'build-rail': () => uBuildRailBtn.click(),
    'build-bridge': () => uBuildBridgeBtn.click(),
    'spawn-train': () => uSpawnTrainBtn.click(),
    'spawn-bus': () => uSpawnBusBtn.click(),
    'spawn-truck': () => uSpawnTruckBtn.click(),
    'spawn-car': () => uSpawnCarBtn.click(),
    'spawn-cargo-plane': () => uSpawnPlaneBtn.click(),
    'spawn-cargo-ship': () => uSpawnShipBtn.click(),
    'train-chariot': () => uTrainChariotBtn.click(),
    'train-infantry': () => uTrainInfantryBtn.click(),
    'train-archers': () => uTrainArchersBtn.click(),
    'build-gatehouse': () => uBuildGatehouseBtn.click(),
    'build-structures': () => uBuildStructuresBtn.click(),
    wonders: () => uWondersBtn.click(),
    tech: () => uTechBtn.click(),
    diplomacy: () => toggleDiplomacy(),
    skirmish: () => toggleSkirmish(),
    models: () => openCivModelViewer(currentGame),
  };

  function triggerUnifiedAction(actionId) {
    const fn = unifiedActionHandlers[actionId];
    if (typeof fn === 'function') {
      fn();
      return true;
    }
    return false;
  }

  function openModelViewer() {
    openCivModelViewer(currentGame);
  }

  onStartBuildUpdated = update;

  return {
    el: root,
    update,
    setGame,
    startBuild,
    triggerUnifiedAction,
    openModelViewer,
    setUnifiedTab,
    getActiveUnifiedTab: () => activeUnifiedTab,
    isTechTreeOpen: () => techModalOpen,
    isDiplomacyOpen: () => diploModalOpen,
    isSkirmishOpen: () => skirmishModalOpen,
    openTechTree,
    closeTechTree,
    toggleTechTree,
    openDiplomacy,
    closeDiplomacy,
    toggleDiplomacy,
    openWarStats,
    closeWarStats,
    toggleWarStats,
    openSkirmish,
    closeSkirmish,
    toggleSkirmish,
    openObjectives,
    closeObjectives,
    toggleObjectives,
    openVictorySummary,
    closeVictorySummary,
    toggleVictorySummary,
    destroy,
  };
}
