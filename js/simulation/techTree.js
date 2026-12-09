/**
 * Deterministic 4-Tier Tech Tree, Education Level & Research Point simulation engine.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.research` is initialized lazily via `ensureResearchState(state)` so untouched
 * baseline games preserve identical world hashes.
 */
import { RESEARCH_BUILDING_YIELDS, TECH_TREE, TECH_BY_ID, TECH_AGES } from '../config/techTree.js';
import { NATION_ERAS, NATION_ERA_BY_ID } from '../config/nationEras.js';
import { MODEL_BY_ID } from '../config/vehicles.js';
import { RAIL_TYPES, trackTypeAvailable } from '../config/railTypes.js';
import { BRIDGE_TYPES, bridgeType as lookupBridgeType, bridgeSpanLimits, autoBridgeType } from '../config/bridges.js';
import { AIRPORT_TYPES, DEFAULT_AIRPORT_TYPE } from './airportTypes.js';
import {
  POWER_BUILDING_BY_ID,
  SUBSTATION_RADIUS,
  WATER_BUILDING_BY_ID,
  WATER_TOWER_RADIUS,
} from '../config/supplyBuildings.js';
import { TICKS_PER_DAY } from './constants.js';
import { getSetting } from './settings.js';
import { isNationMode, isNationTechUnlocked } from './nationProgress.js';
import { NATION_TECH_BY_ID } from '../config/nationEras.js';
import { companyById } from './owner.js';
import { workforceEnabled, staffingRatio } from './workforce.js';
import { powerGridEnabled } from './powerGrid.js';
import { waterEnabled } from './waterNetwork.js';

/** Number of simulation ticks between daily research cycles (1x per calendar day). */
export const RESEARCH_CYCLE_TICKS = TICKS_PER_DAY;

/** Tech age index (Age V: Information Age) where automatic town evolution unlocks. */
export const AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX = 4;

/** Nation era index (`information_age` in `NATION_ERAS`) where automatic town evolution unlocks. */
export const AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX = 5;

const MIN_ENV_MULT = 0.25;
const MIN_WORKER_REQ_MULT = 0.35;
const MIN_RUNNING_COST_MULT = 0.60;

/**
 * Mapping from transport category keys to required `TECH_TREE` ids when `techTreeGating` is enabled.
 */
export const TRANSPORT_TECH_REQUIREMENTS = Object.freeze({
  diesel_rail: 'industrial_metallurgy',
  airport: 'bauxite_refining',
  airport_basic: 'bauxite_refining',
  airport_major: 'semiconductors',
  aircraft: 'bauxite_refining',
  aircraft_widebody: 'semiconductors',
  road_avenue: 'urban_planning',
  road_boulevard: 'urban_planning',
  road_highway: 'smart_traffic_control',
  bridge_steel: 'industrial_metallurgy',
  bridge_tubular: 'semiconductors',
  bridge_silicon: 'automation_robotics',
  modern_trams: 'smart_traffic_control',
  heavy_trucks: 'automotive_engineering',
  modern_buses: 'automotive_engineering',
  electric_rail: 'smart_traffic_control',
  monorail: 'semiconductors',
  high_speed_rail: 'semiconductors',
  maglev_rail: 'automation_robotics',
  ev_transit: 'green_metropolis',
  autonomous_fleet: 'neural_compute_grid',
  aerial_mobility: 'aerial_smart_mobility',
  vertiport: 'aerial_smart_mobility',
});

const DIESEL_LOCO_IDS = new Set([
  'eng_thunder',
  'eng_arrow',
  'eng_twin_thunder',
  'eng_metro_emu',
  'eng_powernaut_diesel',
  'eng_ploddy_diesel',
]);

const HIGH_SPEED_RAIL_IDS = new Set([
  'eng_bolt',
  'eng_shinkansen',
  'eng_heavy_freight',
]);

const EV_TRANSIT_IDS = new Set([
  'bus_lowfloor_ev',
  'bus_hydrogen',
  'trk_ev_courier',
]);

const AUTOMOTIVE_ROAD_IDS = new Set([
  'trk_heavy',
  'trk_artic',
  'trk_reefer_food',
  'trk_mining_dumper',
  'trk_steel_flatbed',
  'trk_concrete_mixer',
  'trk_container_semi',
  'bus_express',
  'bus_modern',
  'bus_artic',
  'bus_doubledecker',
  'bus_artic_brt',
  'bus_express_coach',
  'bus_minishuttle',
  'bus_ploddy2',
  'bus_ploddy3',
]);

const MODERN_TRAM_IDS = new Set([
  'tram_lowfloor',
  'tram_metro_lrt',
  'tram_highcap',
  'tram_artic',
]);

const WIDEBODY_AIRCRAFT_IDS = new Set([
  'ac_il86',
  'ac_a320',
  'ac_ssj100',
  'ac_b777',
  'air_widebody_ng',
]);

const ROAD_TYPE_KEY_MAP = Object.freeze({
  avenue: 'road_avenue',
  boulevard: 'road_boulevard',
  highway: 'road_highway',
});

/** Nation Mode: required Nation tech per road type (null = always allowed). */
const NATION_ROAD_TECH = Object.freeze({
  street: null,
  oneway: null,
  avenue: 'internal_combustion',
  boulevard: 'internal_combustion',
  highway: 'interstate_highways',
});

/** Nation Mode: required Nation tech per bridge type id. */
const NATION_BRIDGE_TECH = Object.freeze({
  wooden: 'carpentry_timber',
  concrete: 'masonry_roads',
  suspension_concrete: 'masonry_roads',
  girder_steel: 'bessemer_steel',
  girder_steel_2: 'bessemer_steel',
  suspension_steel: 'bessemer_steel',
  suspension_steel_2: 'bessemer_steel',
  cantilever_steel: 'bessemer_steel',
  cantilever_steel_2: 'bessemer_steel',
  cantilever_steel_3: 'bessemer_steel',
  tubular_steel: 'electrification',
  tubular_steel_2: 'computing_networks',
  tubular_silicon: 'computing_networks',
});

/** Nation Mode: required Nation tech per track type (rail id 0-3, electrification flag handled separately). */
const NATION_TRACK_TECH = Object.freeze({
  steam: 'steam_locomotion',
  electric: 'electrification',
  monorail: 'computing_networks',
  maglev: 'maglev_propulsion',
});

const NATION_RAIL_KEY_TECH = Object.freeze({
  steam_rail: 'steam_locomotion',
  diesel_rail: 'diesel_traction',
  electric_rail: 'electrification',
  monorail: 'computing_networks',
  maglev_rail: 'maglev_propulsion',
});

const FREE_BRIDGE_IDS = new Set([
  'wooden',
  'concrete',
  'suspension_concrete',
]);

const SILICON_BRIDGE_IDS = new Set([
  'tubular_steel_2',
  'tubular_silicon',
]);

const TUBULAR_BRIDGE_IDS = new Set([
  'tubular_steel',
]);

const STEEL_BRIDGE_IDS = new Set([
  'girder_steel',
  'suspension_steel',
  'suspension_steel_2',
  'cantilever_steel',
  'cantilever_steel_2',
  'cantilever_steel_3',
  'girder_steel_2',
]);

const BASIC_AIRPORT_IDS = new Set([
  'small',
  'city',
  'commuter',
  'heliport',
]);

const MAJOR_AIRPORT_IDS = new Set([
  'metropolitan',
  'international',
  'helidepot',
  'helistation',
]);

const VERTIPORT_AIRPORT_IDS = new Set([
  'vertiport',
]);

const AUTONOMOUS_FLEET_IDS = new Set([
  'bus_robo_pod',
  'trk_robo_hauler',
  'eng_ai_maglev',
]);

const AERIAL_MOBILITY_IDS = new Set([
  'air_cargo_drone',
  'air_evtol_taxi',
]);

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/**
 * Pure read-only check for whether Tech-Driven Ages mode is active.
 * Never mutates `state.settings` or `state.research`.
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isTechDrivenAges(state) {
  return getSetting(state, 'techDrivenAges') === true;
}

/**
 * Compute the current progression age purely from `state.research?.unlocked` (highest unlocked tech tier, 0 if none).
 * NEVER reads `state.date.year` and never mutates `state`.
 *
 * @param {object} state game state
 * @returns {typeof TECH_AGES[number]}
 */
export function getCurrentTechAge(state, companyId = undefined) {
  const target = getResearchTarget(state, companyId);
  const unlocked = target && Array.isArray(target.unlocked)
    ? target.unlocked
    : null;
  let maxTier = 0;
  if (unlocked) {
    for (let i = 0; i < unlocked.length; i++) {
      const tech = TECH_BY_ID[unlocked[i]];
      if (tech && typeof tech.tier === 'number' && tech.tier > maxTier) {
        maxTier = tech.tier;
      }
    }
  }
  const idx = Math.max(0, Math.min(TECH_AGES.length - 1, maxTier));
  return TECH_AGES[idx];
}

/** Alias for `getCurrentTechAge`. */
export const getTechAge = getCurrentTechAge;

/** Return the current progression age id string (e.g. `'ai_robotics_age'`). */
export function getTechEra(state, companyId = undefined) {
  return getCurrentTechAge(state, companyId).id;
}

/**
 * Pure read-only check for whether automatic town evolution (town growth, zoning auto-development,
 * and funding new buildings) is currently blocked until Information Age.
 * Returns `false` immediately when `manualTownEvolutionUntilInfoAge` is off (zero-cost for Classic Mode).
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isTownAutoEvolutionBlocked(state) {
  if (!getSetting(state, 'manualTownEvolutionUntilInfoAge')) return false;
  if (state?.settings?.nationMode || (state?.nation && state.nation.enabled)) {
    const eraId = state?.nation && typeof state.nation.era === 'string' ? state.nation.era : 'stone_age';
    const era = NATION_ERA_BY_ID[eraId] || NATION_ERAS[0];
    return era.index < AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX;
  }
  let maxAgeIdx = getCurrentTechAge(state, null).index;
  const rivals = Array.isArray(state?.rivals) ? state.rivals : null;
  if (rivals) {
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      if (r && r.isHuman === true && !r.bankrupt) {
        const idx = getCurrentTechAge(state, r.id).index;
        if (idx > maxAgeIdx) maxAgeIdx = idx;
      }
    }
  }
  return maxAgeIdx < AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX;
}

function bridgeTechId(bridgeId) {
  if (!bridgeId || FREE_BRIDGE_IDS.has(bridgeId)) return null;
  if (SILICON_BRIDGE_IDS.has(bridgeId)) return TRANSPORT_TECH_REQUIREMENTS.bridge_silicon;
  if (TUBULAR_BRIDGE_IDS.has(bridgeId)) return TRANSPORT_TECH_REQUIREMENTS.bridge_tubular;
  if (STEEL_BRIDGE_IDS.has(bridgeId) || bridgeId.includes('steel')) return TRANSPORT_TECH_REQUIREMENTS.bridge_steel;
  return null;
}

/**
 * Determine the required `TECH_TREE` entry for a vehicle model object, vehicle model id,
 * or transport/infrastructure key string. Returns `null` for starter/ungated transport.
 * Does not mutate `state`.
 *
 * @param {string|object|null|undefined} modelOrKey
 * @returns {object|null}
 */
export function getTransportTechRequirement(modelOrKey) {
  if (!modelOrKey) return null;

  if (typeof modelOrKey === 'string') {
    if (Object.prototype.hasOwnProperty.call(TRANSPORT_TECH_REQUIREMENTS, modelOrKey)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS[modelOrKey]] || null;
    }
    if (Object.prototype.hasOwnProperty.call(ROAD_TYPE_KEY_MAP, modelOrKey)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS[ROAD_TYPE_KEY_MAP[modelOrKey]]] || null;
    }
    if (VERTIPORT_AIRPORT_IDS.has(modelOrKey)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.vertiport] || null;
    }
    if (MAJOR_AIRPORT_IDS.has(modelOrKey)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.airport_major] || null;
    }
    if (BASIC_AIRPORT_IDS.has(modelOrKey)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.airport_basic] || null;
    }
    const bTech = bridgeTechId(modelOrKey);
    if (bTech) return TECH_BY_ID[bTech] || null;
    if (FREE_BRIDGE_IDS.has(modelOrKey)) return null;

    const lookedUp = MODEL_BY_ID[modelOrKey];
    if (!lookedUp) return null;
    modelOrKey = lookedUp;
  }

  if (typeof modelOrKey !== 'object') return null;
  const id = typeof modelOrKey.id === 'string' ? modelOrKey.id : '';
  const kind = typeof modelOrKey.kind === 'string' ? modelOrKey.kind : '';

  if (!kind && id) {
    if (Object.prototype.hasOwnProperty.call(ROAD_TYPE_KEY_MAP, id)) {
      return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS[ROAD_TYPE_KEY_MAP[id]]] || null;
    }
    if (VERTIPORT_AIRPORT_IDS.has(id)) return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.vertiport] || null;
    if (MAJOR_AIRPORT_IDS.has(id)) return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.airport_major] || null;
    if (BASIC_AIRPORT_IDS.has(id)) return TECH_BY_ID[TRANSPORT_TECH_REQUIREMENTS.airport_basic] || null;
    const bTech = bridgeTechId(id);
    if (bTech) return TECH_BY_ID[bTech] || null;
    if (FREE_BRIDGE_IDS.has(id)) return null;
  }

  if (AUTONOMOUS_FLEET_IDS.has(id)) {
    return TECH_BY_ID.neural_compute_grid || null;
  }
  if (AERIAL_MOBILITY_IDS.has(id)) {
    return TECH_BY_ID.aerial_smart_mobility || null;
  }
  if (typeof modelOrKey.tech === 'string' && TECH_BY_ID[modelOrKey.tech]) {
    return TECH_BY_ID[modelOrKey.tech];
  }
  if (modelOrKey.railType === 3 || modelOrKey.traction === 'maglev' || id.includes('maglev')) {
    return TECH_BY_ID.automation_robotics || null;
  }
  if (modelOrKey.railType === 2 || modelOrKey.traction === 'monorail') {
    return TECH_BY_ID.semiconductors || null;
  }
  if (HIGH_SPEED_RAIL_IDS.has(id)) {
    return TECH_BY_ID.semiconductors || null;
  }
  if (modelOrKey.traction === 'electric') {
    return TECH_BY_ID.smart_traffic_control || null;
  }
  if (EV_TRANSIT_IDS.has(id)) {
    return TECH_BY_ID.green_metropolis || null;
  }
  if (WIDEBODY_AIRCRAFT_IDS.has(id)) {
    return TECH_BY_ID.semiconductors || null;
  }
  if (kind === 'aircraft') {
    return TECH_BY_ID.bauxite_refining || null;
  }
  if (id === 'ship_hydrofoil') {
    return TECH_BY_ID.bauxite_refining || null;
  }
  if (id === 'ship_panamax') {
    return TECH_BY_ID.automotive_engineering || null;
  }
  if (DIESEL_LOCO_IDS.has(id)) {
    return TECH_BY_ID.industrial_metallurgy || null;
  }
  if (AUTOMOTIVE_ROAD_IDS.has(id)) {
    return TECH_BY_ID.automotive_engineering || null;
  }
  if (MODERN_TRAM_IDS.has(id)) {
    return TECH_BY_ID.smart_traffic_control || null;
  }
  return null;
}

/** Derive the Nation tech required for a vehicle model object (Nation Mode only). */
function nationVehicleTech(m) {
  if (typeof m.nationTech === 'string') return m.nationTech;
  const id = typeof m.id === 'string' ? m.id : '';
  const kind = typeof m.kind === 'string' ? m.kind : '';
  if (kind === 'engine') {
    if (m.traction === 'electric') return NATION_TRACK_TECH.electric;
    if (m.traction === 'monorail') return NATION_TRACK_TECH.monorail;
    if (m.traction === 'maglev') return NATION_TRACK_TECH.maglev;
    if (DIESEL_LOCO_IDS.has(id)) return 'diesel_traction';
    return NATION_TRACK_TECH.steam;
  }
  if (kind === 'wagon') {
    if (m.railType === 2) return NATION_TRACK_TECH.monorail;
    if (m.railType === 3) return NATION_TRACK_TECH.maglev;
    return NATION_TRACK_TECH.steam;
  }
  if (kind === 'bus' || kind === 'truck') return 'internal_combustion';
  if (kind === 'tram') return id === 'tram_horse' ? 'masonry_roads' : 'electrification';
  if (kind === 'aircraft') return 'commercial_aviation';
  if (kind === 'ship') return 'coal_mining_steam';
  return null;
}

function nationRoadTech(roadTypeId) {
  if (typeof roadTypeId !== 'string') return null;
  const key = roadTypeId.startsWith('road_') ? roadTypeId.slice(5) : roadTypeId;
  return Object.prototype.hasOwnProperty.call(NATION_ROAD_TECH, key) ? NATION_ROAD_TECH[key] : null;
}

function nationTrackTech(railTypeId, electric) {
  const id = railTypeId | 0;
  if (id === 3) return NATION_TRACK_TECH.maglev;
  if (id === 2) return NATION_TRACK_TECH.monorail;
  if (electric === true || id === 1) return NATION_TRACK_TECH.electric;
  return NATION_TRACK_TECH.steam;
}

/**
 * Nation Mode: required Nation tech id for a road/rail/bridge/airport key or a vehicle model
 * (object or id). Returns `null` when nothing is required. Does not mutate `state`.
 *
 * @param {string|object|null|undefined} modelOrKey
 * @returns {string|null}
 */
export function getNationTransportTech(modelOrKey) {
  if (!modelOrKey) return null;
  if (typeof modelOrKey === 'string') {
    const key = modelOrKey;
    const road = nationRoadTech(key);
    if (road !== null) return road;
    if (Object.prototype.hasOwnProperty.call(NATION_ROAD_TECH, key.startsWith('road_') ? key.slice(5) : key)) return null;
    if (Object.prototype.hasOwnProperty.call(NATION_BRIDGE_TECH, key)) return NATION_BRIDGE_TECH[key];
    if (Object.prototype.hasOwnProperty.call(NATION_RAIL_KEY_TECH, key)) return NATION_RAIL_KEY_TECH[key];
    if (Object.prototype.hasOwnProperty.call(AIRPORT_TYPES, key) || key === 'airport' || key.startsWith('airport_')) {
      return 'commercial_aviation';
    }
    const looked = MODEL_BY_ID[key];
    if (!looked) return null;
    return nationVehicleTech(looked);
  }
  if (typeof modelOrKey !== 'object') return null;
  return nationVehicleTech(modelOrKey);
}

/**
 * Human-readable requirement for a locked transport item: the Nation tech entry in Nation Mode,
 * otherwise the Age I-VI `TECH_TREE` entry. Returns `null` when nothing is required.
 *
 * @param {object} state game state
 * @param {string|object} modelOrKey
 * @returns {object|null} object with at least `{ id, name }`
 */
export function getProgressionRequirement(state, modelOrKey) {
  if (isNationMode(state)) {
    const id = getNationTransportTech(modelOrKey);
    return id ? (NATION_TECH_BY_ID[id] || { id, name: id }) : null;
  }
  return getTransportTechRequirement(modelOrKey);
}

/**
 * True when transport gating applies: Tech-Driven Ages, `techTreeGating`, or Nation Mode.
 *
 * @param {object} state game state
 * @returns {boolean}
 */
export function isProgressionGated(state) {
  return isTechDrivenAges(state) || getSetting(state, 'techTreeGating') === true || isNationMode(state);
}

/**
 * Check whether a vehicle model or transport key is unlocked given `techTreeGating` / `techDrivenAges`
 * and `state.research.unlocked`. Returns `true` whenever both are off so classic OpenTTD games
 * remain unchanged. Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string|object} modelOrKey vehicle model object, model id, or transport key
 * @returns {boolean}
 */
export function isTransportUnlocked(state, modelOrKey, companyId = undefined) {
  const nation = isNationMode(state);
  if (!nation && typeof modelOrKey === 'string' && MODEL_BY_ID[modelOrKey]?.nationOnly === true) return false;
  if (!nation && modelOrKey && typeof modelOrKey === 'object' && modelOrKey.nationOnly === true) return false;
  if (nation) {
    const nTech = getNationTransportTech(modelOrKey);
    return !nTech || isNationTechUnlocked(state, nTech);
  }
  if (!getSetting(state, 'techTreeGating') && !isTechDrivenAges(state)) return true;
  const req = getTransportTechRequirement(modelOrKey);
  if (!req) return true;
  return isTechUnlocked(state, req.id, companyId);
}

/**
 * Pure read-only check for whether a vehicle model is unlocked for purchase.
 * When `isTechDrivenAges(state)` is true: returns `isTransportUnlocked(state, model)`,
 * completely bypassing `introYear` and `obsoleteYear`.
 * When false: preserves existing calendar-year + `techTreeGating` logic.
 *
 * @param {object} state game state
 * @param {string|object} model vehicle model object or model id
 * @param {boolean} [neverExpire] override for `neverExpireVehicles` setting
 * @returns {boolean}
 */
export function isVehicleUnlocked(state, model, neverExpire, companyId = undefined) {
  const m = typeof model === 'string' ? MODEL_BY_ID[model] : model;
  if (!m) return false;
  if (m.nationOnly === true && !isNationMode(state)) return false;
  if (isNationMode(state) || isTechDrivenAges(state)) {
    return isTransportUnlocked(state, m, companyId);
  }
  const year = state && state.date ? state.date.year : 0;
  const keep = neverExpire !== undefined ? !!neverExpire : getSetting(state, 'neverExpireVehicles') === true;
  if (!(m.introYear <= year && (keep || !(m.obsoleteYear <= year)))) return false;
  return isTransportUnlocked(state, m, companyId);
}

/**
 * Pure read-only check for whether a rail track type (and optional electrification) is unlocked.
 * When `isTechDrivenAges(state)` is true: checks `isTransportUnlocked` only, bypassing `trackTypeAvailable(id, year)`.
 * When false: preserves existing `trackTypeAvailable` + `techTreeGating` logic.
 *
 * @param {object} state game state
 * @param {number} railTypeId 0 = rail, 2 = monorail, 3 = maglev
 * @param {boolean} [electric=false] true when requesting electrified rail / catenary
 * @returns {boolean}
 */
export function isTrackTypeUnlocked(state, railTypeId, electric = false, companyId = undefined) {
  const id = railTypeId | 0;
  if (!RAIL_TYPES[id] && id !== 1) return false;
  if (isNationMode(state)) return isNationTechUnlocked(state, nationTrackTech(id, electric === true));
  if (isTechDrivenAges(state)) {
    if (id === 3) return isTransportUnlocked(state, 'maglev_rail', companyId);
    if (id === 2) return isTransportUnlocked(state, 'monorail', companyId);
    if (electric === true || id === 1) return isTransportUnlocked(state, 'electric_rail', companyId);
    return true;
  }
  const year = state && state.date ? state.date.year : 0;
  if (id !== 1 && !trackTypeAvailable(id, year)) return false;
  if (getSetting(state, 'techTreeGating') === true) {
    if (id === 3) return isTransportUnlocked(state, 'maglev_rail', companyId);
    if (id === 2) return isTransportUnlocked(state, 'monorail', companyId);
    if (electric === true || id === 1) return isTransportUnlocked(state, 'electric_rail', companyId);
  }
  return true;
}

/**
 * Pure read-only check for whether a road type is unlocked.
 * Gates `avenue`/`boulevard` (`urban_planning`) and `highway` (`smart_traffic_control`)
 * when `techDrivenAges || techTreeGating` is active.
 *
 * @param {object} state game state
 * @param {string} roadTypeId 'street' | 'oneway' | 'avenue' | 'boulevard' | 'highway'
 * @returns {boolean}
 */
export function isRoadTypeUnlocked(state, roadTypeId, companyId = undefined) {
  if (isNationMode(state)) {
    const nTech = nationRoadTech(roadTypeId);
    return !nTech || isNationTechUnlocked(state, nTech);
  }
  if (!isTechDrivenAges(state) && getSetting(state, 'techTreeGating') !== true) return true;
  if (typeof roadTypeId !== 'string') return true;
  if (roadTypeId === 'avenue' || roadTypeId === 'road_avenue') return isTransportUnlocked(state, 'road_avenue', companyId);
  if (roadTypeId === 'boulevard' || roadTypeId === 'road_boulevard') return isTransportUnlocked(state, 'road_boulevard', companyId);
  if (roadTypeId === 'highway' || roadTypeId === 'road_highway') return isTransportUnlocked(state, 'road_highway', companyId);
  return true;
}

/**
 * Pure read-only check for whether a bridge type is unlocked.
 * When `isTechDrivenAges(state)` is true: wooden/concrete/suspension_concrete are free,
 * steel bridges require `industrial_metallurgy`, `tubular_steel` requires `semiconductors`,
 * and `tubular_steel_2`/`tubular_silicon` require `automation_robotics`.
 * When false: uses `introYear <= year`.
 *
 * @param {object} state game state
 * @param {string|object} bridgeType bridge type object or id
 * @returns {boolean}
 */
export function isBridgeTypeUnlocked(state, bridgeType, companyId = undefined) {
  const bt = typeof bridgeType === 'string' ? lookupBridgeType(bridgeType) : bridgeType;
  if (!bt) return false;
  if (isNationMode(state)) {
    const nTech = NATION_BRIDGE_TECH[bt.id] || null;
    return !nTech || isNationTechUnlocked(state, nTech);
  }
  if (isTechDrivenAges(state)) {
    const techId = bridgeTechId(bt.id);
    if (!techId) return true;
    return isTechUnlocked(state, techId, companyId);
  }
  const year = state && state.date ? state.date.year : 0;
  return bt.introYear === 0 || year >= bt.introYear;
}

/**
 * Tech-aware counterpart to `autoBridgeType(year, len)`: picks the fastest unlocked bridge type
 * whose span limits fit `len` tiles (heads included).
 *
 * @param {object} state game state
 * @param {number} len span length including both heads
 * @returns {object|null}
 */
export function autoBridgeTypeForState(state, len, companyId = undefined) {
  if (!isTechDrivenAges(state) && !isNationMode(state)) {
    const year = state && state.date ? state.date.year : 0;
    return autoBridgeType(year, len);
  }
  let best = null;
  for (let i = 0; i < BRIDGE_TYPES.length; i++) {
    const t = BRIDGE_TYPES[i];
    if (!isBridgeTypeUnlocked(state, t, companyId)) continue;
    const [lo, hi] = bridgeSpanLimits(t);
    if (len >= lo && len <= hi && (!best || t.speed > best.speed)) best = t;
  }
  return best;
}

/**
 * Pure read-only check for whether an airport type is unlocked.
 * When `isTechDrivenAges(state)` is true: `small`/`city`/`commuter`/`heliport` require `bauxite_refining`,
 * and `metropolitan`/`international`/`helidepot`/`helistation` require `semiconductors` (bypassing `introYear`).
 * When false: uses `introYear <= year` + `techTreeGating`.
 *
 * @param {object} state game state
 * @param {string|object} airportTypeId airport type id or spec object
 * @returns {boolean}
 */
export function isAirportTypeUnlocked(state, airportTypeId, companyId = undefined) {
  const id = typeof airportTypeId === 'string'
    ? airportTypeId
    : (airportTypeId && typeof airportTypeId.id === 'string' ? airportTypeId.id : DEFAULT_AIRPORT_TYPE);
  const spec = AIRPORT_TYPES[id];
  if (!spec) return false;
  if (isNationMode(state)) return isNationTechUnlocked(state, 'commercial_aviation');
  const reqKey = VERTIPORT_AIRPORT_IDS.has(id)
    ? 'vertiport'
    : (MAJOR_AIRPORT_IDS.has(id) ? 'airport_major' : 'airport_basic');
  if (isTechDrivenAges(state)) {
    return isTransportUnlocked(state, reqKey, companyId);
  }
  const year = state && state.date ? state.date.year : 0;
  if (spec.introYear && year < spec.introYear) return false;
  if (getSetting(state, 'techTreeGating') === true) {
    return isTransportUnlocked(state, reqKey, companyId);
  }
  return true;
}

/**
 * Compute staffing ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchStaffingRatio(state, b) {
  if (typeof b.staffingRatio === 'number' && Number.isFinite(b.staffingRatio)) {
    return clamp01(b.staffingRatio);
  }
  if (typeof b.staffed === 'number' && typeof b.jobs === 'number' && b.jobs > 0) {
    return clamp01(b.staffed / b.jobs);
  }
  const byB = state.workforce && state.workforce.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    const rec = byB[b.id];
    if (rec && rec.jobs > 0) return clamp01(rec.staffed / rec.jobs);
  }
  if (workforceEnabled(state)) {
    return clamp01(staffingRatio(state, b.id));
  }
  return 1;
}

/**
 * Compute power operational ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchPowerRatio(state, b) {
  if (typeof b.powerRatio === 'number' && Number.isFinite(b.powerRatio)) {
    return clamp01(b.powerRatio);
  }
  if (typeof b.powered === 'boolean') {
    return b.powered ? 1 : 0;
  }
  const byB = state.powerGrid && state.powerGrid.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    return clamp01(byB[b.id]);
  }
  if (!powerGridEnabled(state)) return 1;

  const o = originOf(b);
  if (!o) return 0;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let bestSub = null;
  let bestDist = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const node = buildings[i];
    if (!node || node.stage !== 3) continue;
    const spec = POWER_BUILDING_BY_ID[node.buildingId];
    if (!spec || spec.powerNode !== 'substation') continue;
    const no = originOf(node);
    if (!no) continue;
    const rad = Number.isFinite(spec.powerServiceRadius) && spec.powerServiceRadius >= 0
      ? spec.powerServiceRadius
      : SUBSTATION_RADIUS;
    const d = Math.abs(no.x - o.x) + Math.abs(no.y - o.y);
    if (d <= rad && (d < bestDist || (d === bestDist && bestSub && node.id < bestSub.id))) {
      bestSub = node;
      bestDist = d;
    }
  }
  if (!bestSub) return 0;
  const nets = state.powerGrid && Array.isArray(state.powerGrid.networks) ? state.powerGrid.networks : null;
  if (!nets) return 0;
  for (let i = 0; i < nets.length; i++) {
    const net = nets[i];
    if (net && Array.isArray(net.nodes) && net.nodes.includes(bestSub.id)) {
      return clamp01(net.ratio);
    }
  }
  return 0;
}

/**
 * Compute water operational ratio (0..1) for a research building in strict/Republic research mode.
 */
function researchWaterRatio(state, b) {
  if (typeof b.waterRatio === 'number' && Number.isFinite(b.waterRatio)) {
    return clamp01(b.waterRatio);
  }
  if (typeof b.watered === 'boolean') {
    return b.watered ? 1 : 0;
  }
  const byB = state.waterNetwork && state.waterNetwork.byBuilding;
  if (byB && Object.prototype.hasOwnProperty.call(byB, b.id)) {
    return clamp01(byB[b.id]);
  }
  if (!waterEnabled(state)) return 1;

  const o = originOf(b);
  if (!o) return 0;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  let bestTower = null;
  let bestDist = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const node = buildings[i];
    if (!node || node.stage !== 3) continue;
    const spec = WATER_BUILDING_BY_ID[node.buildingId];
    if (!spec || spec.waterNode !== 'tower') continue;
    const no = originOf(node);
    if (!no) continue;
    const rad = Number.isFinite(spec.waterServiceRadius) && spec.waterServiceRadius >= 0
      ? spec.waterServiceRadius
      : WATER_TOWER_RADIUS;
    const d = Math.abs(no.x - o.x) + Math.abs(no.y - o.y);
    if (d <= rad && (d < bestDist || (d === bestDist && bestTower && node.id < bestTower.id))) {
      bestTower = node;
      bestDist = d;
    }
  }
  if (!bestTower) return 0;
  const nets = state.waterNetwork && Array.isArray(state.waterNetwork.networks) ? state.waterNetwork.networks : null;
  if (!nets) return 0;
  for (let i = 0; i < nets.length; i++) {
    const net = nets[i];
    if (net && Array.isArray(net.nodes) && net.nodes.includes(bestTower.id)) {
      return clamp01(net.ratio);
    }
  }
  return 0;
}

/**
 * Lazily create and return `state.research` with default fields.
 *
 * @param {object} state game state
 * @returns {{
 *   points: number,
 *   totalEarned: number,
 *   unlocked: string[],
 *   activeTechId: string|null,
 *   dailyRp: number,
 *   educationLevel: number
 * }|null}
 */
function makeDefaultResearch() {
  return {
    points: 0,
    totalEarned: 0,
    unlocked: [],
    activeTechId: null,
    dailyRp: 0,
    educationLevel: 0,
  };
}

function normalizeResearchRecord(r) {
  if (typeof r.points !== 'number' || !Number.isFinite(r.points)) r.points = 0;
  if (typeof r.totalEarned !== 'number' || !Number.isFinite(r.totalEarned)) r.totalEarned = 0;
  if (!Array.isArray(r.unlocked)) r.unlocked = [];
  if (typeof r.activeTechId !== 'string') r.activeTechId = null;
  if (typeof r.dailyRp !== 'number' || !Number.isFinite(r.dailyRp)) r.dailyRp = 0;
  if (typeof r.educationLevel !== 'number' || !Number.isFinite(r.educationLevel)) r.educationLevel = 0;
  return r;
}

/**
 * Pure read-only lookup of the research record for `companyId` (or `state.activeCompanyId ?? null`).
 * Host / Co-op (`cid == null`) uses `state.research`; a competitive rival uses `companyById(state, cid).research`.
 * Does not mutate `state`.
 */
export function getResearchTarget(state, companyId = undefined) {
  if (!state) return null;
  const cid = companyId !== undefined ? companyId : (state.activeCompanyId ?? null);
  if (cid == null) return state.research && typeof state.research === 'object' ? state.research : null;
  const comp = companyById(state, cid);
  return comp && comp.research && typeof comp.research === 'object' ? comp.research : null;
}

export function ensureResearchState(state, companyId = undefined) {
  if (!state) return null;
  const cid = companyId !== undefined ? companyId : (state.activeCompanyId ?? null);
  if (cid == null) {
    if (!state.research || typeof state.research !== 'object') {
      state.research = makeDefaultResearch();
      return state.research;
    }
    return normalizeResearchRecord(state.research);
  }
  const comp = companyById(state, cid);
  if (!comp) return null;
  if (!comp.research || typeof comp.research !== 'object') {
    comp.research = makeDefaultResearch();
    return comp.research;
  }
  return normalizeResearchRecord(comp.research);
}

/**
 * Check whether a technology is unlocked in `state` for `companyId`. Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {number|null} [companyId]
 * @returns {boolean}
 */
export function isTechUnlocked(state, techId, companyId = undefined) {
  const target = getResearchTarget(state, companyId);
  if (!target || !Array.isArray(target.unlocked)) return false;
  return target.unlocked.includes(techId);
}

/**
 * Check whether `techId` can currently be researched (exists, not yet unlocked,
 * and every prerequisite in `requires` is unlocked). Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {number|null} [companyId]
 * @returns {boolean}
 */
export function canResearchTech(state, techId, companyId = undefined) {
  const tech = TECH_BY_ID[techId];
  if (!tech) return false;
  if (isTechUnlocked(state, techId, companyId)) return false;
  for (let i = 0; i < tech.requires.length; i++) {
    if (!isTechUnlocked(state, tech.requires[i], companyId)) return false;
  }
  return true;
}

/**
 * Select a technology as the active research target after verifying prerequisites.
 * Passing `null` clears `activeTechId`.
 *
 * @param {object} state game state
 * @param {string|null} techId technology id or null to clear
 * @param {number|null} [companyId]
 * @returns {{ok: boolean, error?: string, activeTechId: string|null, tech?: object|null}}
 */
export function selectResearch(state, techId, companyId = undefined) {
  const r = ensureResearchState(state, companyId);
  if (!r) return { ok: false, error: 'Missing game state', activeTechId: null, tech: null };

  if (techId === null || techId === '') {
    r.activeTechId = null;
    return { ok: true, activeTechId: null, tech: null };
  }

  const tech = TECH_BY_ID[techId];
  if (!tech) {
    return { ok: false, error: 'Unknown technology', activeTechId: r.activeTechId, tech: null };
  }
  if (isTechUnlocked(state, techId, companyId)) {
    return { ok: false, error: 'Technology already unlocked', activeTechId: r.activeTechId, tech };
  }
  if (!canResearchTech(state, techId, companyId)) {
    return { ok: false, error: 'Prerequisites not met', activeTechId: r.activeTechId, tech };
  }

  r.activeTechId = techId;
  return { ok: true, activeTechId: techId, tech };
}

/**
 * Unlock a technology immediately if `opts.free` is true, or if prerequisites are met
 * and `research.points >= tech.cost` (deducting `tech.cost`).
 * Clears `activeTechId` if it matches `techId`.
 *
 * @param {object} state game state
 * @param {string} techId technology id
 * @param {{free?: boolean, owner?: number|null}} [opts={}]
 * @param {number|null} [companyId]
 * @returns {{
 *   ok: boolean,
 *   error?: string,
 *   unlocked: boolean,
 *   techId: string,
 *   tech: object|null,
 *   cost: number,
 *   remainingPoints: number
 * }}
 */
export function unlockTech(state, techId, opts = {}, companyId = undefined) {
  const cid = companyId !== undefined ? companyId : (opts && opts.owner !== undefined ? opts.owner : undefined);
  const r = ensureResearchState(state, cid);
  const tech = TECH_BY_ID[techId] || null;
  if (!r) {
    return { ok: false, error: 'Missing game state', unlocked: false, techId, tech, cost: 0, remainingPoints: 0 };
  }
  if (!tech) {
    return { ok: false, error: 'Unknown technology', unlocked: false, techId, tech: null, cost: 0, remainingPoints: r.points };
  }
  if (isTechUnlocked(state, techId, cid)) {
    return { ok: false, error: 'Technology already unlocked', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
  }

  const free = !!(opts && opts.free);
  if (!free) {
    if (!canResearchTech(state, techId, cid)) {
      return { ok: false, error: 'Prerequisites not met', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
    }
    if (r.points < tech.cost) {
      return { ok: false, error: 'Not enough research points', unlocked: false, techId, tech, cost: 0, remainingPoints: r.points };
    }
    r.points = Math.max(0, round2(r.points - tech.cost));
  }

  r.unlocked.push(techId);
  if (r.activeTechId === techId) {
    r.activeTechId = null;
  }

  return {
    ok: true,
    unlocked: true,
    techId,
    tech,
    cost: free ? 0 : tech.cost,
    remainingPoints: r.points,
  };
}

/**
 * Aggregate multiplicative bonuses from all unlocked technologies.
 * All factors start at `1.0`; `pollutionMult` and `noiseMult` are clamped to `>= 0.25`.
 * Does not mutate `state`.
 *
 * @param {object} state game state
 * @param {number|null} [companyId]
 * @returns {{
 *   miningMult: number,
 *   factoryMult: number,
 *   farmMult: number,
 *   rpMult: number,
 *   pollutionMult: number,
 *   noiseMult: number,
 *   trafficMult: number,
 *   buildSpeedMult: number
 * }}
 */
export function getTechBonuses(state, companyId = undefined) {
  const bonuses = {
    miningMult: 1.0,
    factoryMult: 1.0,
    farmMult: 1.0,
    rpMult: 1.0,
    pollutionMult: 1.0,
    noiseMult: 1.0,
    trafficMult: 1.0,
    buildSpeedMult: 1.0,
    workerReqMult: 1.0,
    runningCostMult: 1.0,
  };

  const target = getResearchTarget(state, companyId);
  const unlocked = target && Array.isArray(target.unlocked)
    ? target.unlocked
    : [];

  for (let i = 0; i < unlocked.length; i++) {
    const tech = TECH_BY_ID[unlocked[i]];
    if (!tech || !tech.effects) continue;
    const eff = tech.effects;
    if (typeof eff.miningMult === 'number') bonuses.miningMult += eff.miningMult;
    if (typeof eff.factoryMult === 'number') bonuses.factoryMult += eff.factoryMult;
    if (typeof eff.farmMult === 'number') bonuses.farmMult += eff.farmMult;
    if (typeof eff.rpMult === 'number') bonuses.rpMult += eff.rpMult;
    if (typeof eff.pollutionMult === 'number') bonuses.pollutionMult += eff.pollutionMult;
    if (typeof eff.noiseMult === 'number') bonuses.noiseMult += eff.noiseMult;
    if (typeof eff.trafficMult === 'number') bonuses.trafficMult += eff.trafficMult;
    if (typeof eff.buildSpeedMult === 'number') bonuses.buildSpeedMult += eff.buildSpeedMult;
    if (typeof eff.workerReqMult === 'number') bonuses.workerReqMult += eff.workerReqMult;
    if (typeof eff.runningCostMult === 'number') bonuses.runningCostMult += eff.runningCostMult;
  }

  bonuses.miningMult = round4(bonuses.miningMult);
  bonuses.factoryMult = round4(bonuses.factoryMult);
  bonuses.farmMult = round4(bonuses.farmMult);
  bonuses.rpMult = round4(bonuses.rpMult);
  bonuses.pollutionMult = Math.max(MIN_ENV_MULT, round4(bonuses.pollutionMult));
  bonuses.noiseMult = Math.max(MIN_ENV_MULT, round4(bonuses.noiseMult));
  bonuses.trafficMult = round4(bonuses.trafficMult);
  bonuses.buildSpeedMult = round4(bonuses.buildSpeedMult);
  bonuses.workerReqMult = Math.max(MIN_WORKER_REQ_MULT, round4(bonuses.workerReqMult));
  bonuses.runningCostMult = Math.max(MIN_RUNNING_COST_MULT, round4(bonuses.runningCostMult));

  return bonuses;
}

/**
 * Deterministic daily research tick, executing when `state.tick % RESEARCH_CYCLE_TICKS === 0`.
 * Tallies completed (`stage === 3`) education/research buildings in `state.cityBuildings`
 * plus a `+1 RP/day` bootstrap yield if any town exists (suppressed in strict/Republic mode
 * when research buildings exist so unpowered/unstaffed facilities pause research cleanly),
 * applies `rpMult`, updates `educationLevel` (0..100), accumulates `points` & `totalEarned`,
 * and auto-unlocks `activeTechId` once `points >= tech.cost`.
 *
 * @param {object} state game state
 * @returns {{
 *   ticked: boolean,
 *   dailyRp: number,
 *   educationLevel: number,
 *   points: number,
 *   totalEarned: number,
 *   unlockedTechId: string|null,
 *   paused: boolean,
 *   pauseReason: string|null
 * }}
 */
export function tickResearch(state) {
  if (!state) {
    return {
      ticked: false,
      dailyRp: 0,
      educationLevel: 0,
      points: 0,
      totalEarned: 0,
      unlockedTechId: null,
      paused: false,
      pauseReason: null,
      companyUnlocks: [],
    };
  }

  const tick = typeof state.tick === 'number' ? state.tick : 0;
  if (tick % RESEARCH_CYCLE_TICKS !== 0) {
    const cur = state.research;
    const reason = cur && typeof cur.pauseReason === 'string' ? cur.pauseReason : null;
    return {
      ticked: false,
      dailyRp: cur ? cur.dailyRp : 0,
      educationLevel: cur ? cur.educationLevel : 0,
      points: cur ? cur.points : 0,
      totalEarned: cur ? cur.totalEarned : 0,
      unlockedTechId: null,
      paused: !!reason,
      pauseReason: reason,
      companyUnlocks: [],
    };
  }

  const hostRes = tickResearchForCompany(state, null);
  const companyUnlocks = [];
  const rivals = Array.isArray(state.rivals) ? state.rivals : [];
  const techGatingActive = !!(getSetting(state, 'techTreeGating') || isTechDrivenAges(state));
  for (let i = 0; i < rivals.length; i++) {
    const rv = rivals[i];
    if (!rv || rv.bankrupt) continue;
    if (rv.isHuman === true) {
      const prevAge = getCurrentTechAge(state, rv.id);
      const rvRes = tickResearchForCompany(state, rv.id);
      if (rvRes && rvRes.unlockedTechId) {
        const nextAge = getCurrentTechAge(state, rv.id);
        companyUnlocks.push({
          companyId: rv.id,
          techId: rvRes.unlockedTechId,
          prevAge,
          nextAge,
        });
      }
    } else if (techGatingActive) {
      const prevAge = getCurrentTechAge(state, rv.id);
      const rState = ensureResearchState(state, rv.id);
      if (rState && (!rState.activeTechId || !canResearchTech(state, rState.activeTechId, rv.id))) {
        const nextTech = pickNextAiTech(state, rv.id);
        if (nextTech) rState.activeTechId = nextTech.id;
      }
      const rvRes = tickResearchForCompany(state, rv.id);
      if (rvRes && rvRes.unlockedTechId) {
        const nextAge = getCurrentTechAge(state, rv.id);
        companyUnlocks.push({
          companyId: rv.id,
          techId: rvRes.unlockedTechId,
          prevAge,
          nextAge,
        });
        if (rState) {
          const afterNext = pickNextAiTech(state, rv.id);
          if (afterNext) rState.activeTechId = afterNext.id;
        }
      }
    }
  }
  return { ...hostRes, companyUnlocks };
}

/** Deterministically select the next available technology for an AI rival (lowest tier, lowest cost, catalog order). */
function pickNextAiTech(state, companyId) {
  let best = null;
  for (let i = 0; i < TECH_TREE.length; i++) {
    const t = TECH_TREE[i];
    if (!canResearchTech(state, t.id, companyId)) continue;
    if (!best || t.tier < best.tier || (t.tier === best.tier && t.cost < best.cost)) {
      best = t;
    }
  }
  return best;
}

function tickResearchForCompany(state, companyId) {
  const r = ensureResearchState(state, companyId);
  if (!r) {
    return {
      ticked: false,
      dailyRp: 0,
      educationLevel: 0,
      points: 0,
      totalEarned: 0,
      unlockedTechId: null,
      paused: false,
      pauseReason: null,
    };
  }
  const strictResearch = !!(getSetting(state, 'techTreeGating') || getSetting(state, 'republicMode'));
  let baseRp = 0;
  let eduPoints = 0;
  let researchBuildingCount = 0;
  let activeResearchBuildings = 0;
  let unpoweredCount = 0;
  let unstaffedCount = 0;
  let unwateredCount = 0;

  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || b.stage !== 3) continue;
      if ((b.ownerId ?? null) !== companyId) continue;
      const spec = RESEARCH_BUILDING_YIELDS[b.buildingId];
      if (!spec) continue;
      researchBuildingCount++;

      if (strictResearch) {
        const sr = researchStaffingRatio(state, b);
        const pr = researchPowerRatio(state, b);
        const wr = researchWaterRatio(state, b);
        const op = round4(sr * pr * wr);
        if (pr <= 0) unpoweredCount++;
        if (sr <= 0) unstaffedCount++;
        if (wr <= 0) unwateredCount++;
        if (op > 0) activeResearchBuildings++;
        baseRp += spec.rpPerDay * op;
        eduPoints += spec.eduPoints * op;
      } else {
        activeResearchBuildings++;
        baseRp += spec.rpPerDay;
        eduPoints += spec.eduPoints;
      }
    }
  }

  // Bootstrap +1 RP/day whenever at least one town exists so players can unlock Tier 1
  // and placing an unpowered/dry/unstaffed school never traps research below the 1.0 RP/day floor.
  if (Array.isArray(state.towns) && state.towns.length > 0) {
    baseRp += 1;
  }

  let pauseReason = null;
  if (strictResearch && researchBuildingCount > 0 && activeResearchBuildings === 0) {
    const causes = [];
    if (unpoweredCount > 0) causes.push('unpowered');
    if (unstaffedCount > 0) causes.push('unstaffed');
    if (unwateredCount > 0) causes.push('no water');
    pauseReason = causes.length > 0
      ? `Research facilities offline (baseline 1 RP/day only): ${causes.join(', ')}`
      : 'Research facilities offline (baseline 1 RP/day only)';
  }

  const bonuses = getTechBonuses(state, companyId);
  const dailyRp = round2(baseRp * bonuses.rpMult);
  const educationLevel = Math.min(100, Math.max(0, Math.round(eduPoints)));

  r.dailyRp = dailyRp;
  r.educationLevel = educationLevel;
  r.points = round2(r.points + dailyRp);
  r.totalEarned = round2(r.totalEarned + dailyRp);
  if (strictResearch) {
    if (pauseReason) r.pauseReason = pauseReason;
    else delete r.pauseReason;
  }

  let unlockedTechId = null;
  if (r.activeTechId) {
    const activeTech = TECH_BY_ID[r.activeTechId];
    if (activeTech && canResearchTech(state, r.activeTechId, companyId) && r.points >= activeTech.cost) {
      const res = unlockTech(state, r.activeTechId, {}, companyId);
      if (res.ok) unlockedTechId = res.techId;
    }
  }

  return {
    ticked: true,
    dailyRp: r.dailyRp,
    educationLevel: r.educationLevel,
    points: r.points,
    totalEarned: r.totalEarned,
    unlockedTechId,
    paused: !!pauseReason,
    pauseReason,
  };
}

/**
 * Build a UI-ready read-only snapshot of the current research state and every technology's
 * status (`'unlocked' | 'researching' | 'available' | 'locked'`). Does not mutate `state`.
 *
 * @param {object} state game state
 * @returns {{
 *   points: number,
 *   totalEarned: number,
 *   dailyRp: number,
 *   educationLevel: number,
 *   activeTechId: string|null,
 *   pauseReason: string|null,
 *   unlocked: string[],
 *   unlockedCount: number,
 *   totalCount: number,
 *   bonuses: ReturnType<typeof getTechBonuses>,
 *   techs: Array<object>
 * }}
 */
export function getResearchSnapshot(state, companyId = undefined) {
  const r = getResearchTarget(state, companyId);
  const points = r && typeof r.points === 'number' ? r.points : 0;
  const totalEarned = r && typeof r.totalEarned === 'number' ? r.totalEarned : 0;
  const dailyRp = r && typeof r.dailyRp === 'number' ? r.dailyRp : 0;
  const educationLevel = r && typeof r.educationLevel === 'number' ? r.educationLevel : 0;
  const activeTechId = r && typeof r.activeTechId === 'string' ? r.activeTechId : null;
  const pauseReason = r && typeof r.pauseReason === 'string' ? r.pauseReason : null;
  const unlocked = r && Array.isArray(r.unlocked) ? r.unlocked.slice() : [];
  const unlockedSet = new Set(unlocked);
  const bonuses = getTechBonuses(state, companyId);
  const age = getCurrentTechAge(state, companyId);
  const nextAge = TECH_AGES[age.index + 1] || null;

  const techs = TECH_TREE.map((t) => {
    let status = 'locked';
    if (unlockedSet.has(t.id)) {
      status = 'unlocked';
    } else if (activeTechId === t.id) {
      status = 'researching';
    } else if (t.requires.every((req) => unlockedSet.has(req))) {
      status = 'available';
    }

    const progressPct = status === 'unlocked'
      ? 100
      : status === 'researching' && t.cost > 0
        ? Math.min(100, Math.round((points / t.cost) * 100))
        : 0;

    return {
      ...t,
      requires: t.requires.slice(),
      unlocks: t.unlocks.slice(),
      unlocksTransport: Array.isArray(t.unlocksTransport) ? t.unlocksTransport.slice() : [],
      effects: { ...t.effects },
      status,
      progressPct,
    };
  });

  return {
    points,
    totalEarned,
    dailyRp,
    educationLevel,
    activeTechId,
    pauseReason,
    unlocked,
    unlockedCount: unlocked.length,
    totalCount: TECH_TREE.length,
    age,
    nextAge,
    bonuses,
    techs,
  };
}
