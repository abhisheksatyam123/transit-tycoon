/**
 * Canonical 8-Era Progression & Content Registry for Singularity.
 *
 * Pure static config module: ZERO DOM, ZERO simulation imports, named exports only.
 * Unifies the 8 Civ-RTS eras (`CIV_ERAS`), legacy 6-age Tech Tree (`TECH_AGES`),
 * 6-epoch 10,000-year History campaign (`HISTORY_10K_ERAS`), and 5-stage Singularity
 * endgame (`SINGULARITY_STAGES`) into one authoritative era descriptor table powering
 * the HUD top bar, Transport Route Radar lenses, and 4x3 era build grid.
 */
import { CANONICAL_ERAS, normalizeEraId, eraIndexForId, eraIndexForYear } from './eraTable.js';
import { TECH_AGES, TECH_BY_ID } from './techTree.js';

/** Recursively freeze plain config objects and arrays. */
function deepFreeze(value) {
  if (!value || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return value;
}

/**
 * Canonical 8-era definitions in chronological order (0..7), matching `CIV_ERAS` IDs.
 * Every era defines:
 *   - index (0..7), id, roman ('I'..'VIII'), name, subtitle, hudTheme
 *   - topResources (4-5 resource descriptors matching real civFactions/company keys)
 *   - radarLenses (4 Transport Route Radar lenses)
 *   - buildGrid (12 items for the 4x3 era build grid referencing real tool/civBuilding IDs)
 *   - legacyTechAgeIndex (0..5), singularityStageIndex (0..4)
 */
export { CANONICAL_ERAS, normalizeEraId, eraIndexForId, eraIndexForYear };

export const ERA_REGISTRY = deepFreeze([
  {
    index: 0,
    id: 'stone_age',
    roman: 'I',
    name: 'Stone Age',
    subtitle: 'Wilderness Trails & River Crossings',
    hudTheme: 'wood',
    legacyTechAgeIndex: 0,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'food', label: 'Food', icon: 'food' },
      { key: 'stone', label: 'Stone', icon: 'stone' },
      { key: 'science', label: 'Ideas', icon: 'science' },
    ],
    radarLenses: [
      { id: 'trails', label: 'Dirt Trails', icon: 'road', routeKind: 'road', color: '#d97706' },
      { id: 'rivers', label: 'River Fords', icon: 'water', routeKind: 'water', color: '#38bdf8' },
      { id: 'gather', label: 'Gather Routes', icon: 'supply', routeKind: 'supply', color: '#84cc16' },
      { id: 'patrol', label: 'Perimeter', icon: 'defense', routeKind: 'defense', color: '#ef4444' },
    ],
    buildGrid: [
      { id: 'stone_road', label: 'Dirt Trail', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'stone_hut', label: 'Mud Hut', icon: 'housing', actionType: 'civBuilding', targetId: 'mud_hut' },
      { id: 'stone_lumber', label: 'Lumber Camp', icon: 'wood', actionType: 'civBuilding', targetId: 'lumber_camp' },
      { id: 'stone_granary', label: 'Granary', icon: 'food', actionType: 'civBuilding', targetId: 'granary' },
      { id: 'stone_storage', label: 'Storage Pit', icon: 'depot', actionType: 'civBuilding', targetId: 'storage_pit' },
      { id: 'stone_barracks', label: 'Barracks', icon: 'military', actionType: 'civBuilding', targetId: 'barracks' },
      { id: 'stone_wall', label: 'Palisade Wall', icon: 'wall', actionType: 'civBuilding', targetId: 'palisade_wall' },
      { id: 'stone_gate', label: 'Palisade Gate', icon: 'gate', actionType: 'civBuilding', targetId: 'palisade_gate' },
      { id: 'stone_tower', label: 'Watch Tower', icon: 'tower', actionType: 'civBuilding', targetId: 'watch_tower' },
      { id: 'stone_road_depot', label: 'Cart Depot', icon: 'depot', actionType: 'tool', targetId: 'roadDepot' },
      { id: 'stone_truck_stop', label: 'Trading Post', icon: 'station', actionType: 'tool', targetId: 'truckStop' },
      { id: 'stone_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 1,
    id: 'bronze_age',
    roman: 'II',
    name: 'Bronze Age',
    subtitle: 'Ancient Trade & Canals',
    hudTheme: 'stone',
    legacyTechAgeIndex: 0,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'food', label: 'Food', icon: 'food' },
      { key: 'stone', label: 'Stone', icon: 'stone' },
      { key: 'gold', label: 'Gold', icon: 'gold' },
      { key: 'science', label: 'Ideas', icon: 'science' },
    ],
    radarLenses: [
      { id: 'caravan_roads', label: 'Caravan Roads', icon: 'road', routeKind: 'road', color: '#f59e0b' },
      { id: 'canals', label: 'Canals & Rivers', icon: 'canal', routeKind: 'canal', color: '#38bdf8' },
      { id: 'sea_lanes', label: 'Coastal Galleys', icon: 'ship', routeKind: 'ship', color: '#0ea5e9' },
      { id: 'patrol', label: 'Watch Perimeter', icon: 'defense', routeKind: 'defense', color: '#ef4444' },
    ],
    buildGrid: [
      { id: 'bronze_road', label: 'Trade Road', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'bronze_canal', label: 'Canal', icon: 'canal', actionType: 'tool', targetId: 'canal' },
      { id: 'bronze_dock', label: 'River Dock', icon: 'dock', actionType: 'tool', targetId: 'dock' },
      { id: 'bronze_ship_depot', label: 'Boatyard', icon: 'shipDepot', actionType: 'tool', targetId: 'shipDepot' },
      { id: 'bronze_house', label: 'Adobe House', icon: 'housing', actionType: 'civBuilding', targetId: 'adobe_house' },
      { id: 'bronze_quarry', label: 'Quarry Camp', icon: 'stone', actionType: 'civBuilding', targetId: 'quarry_camp' },
      { id: 'bronze_smithy', label: 'Bronze Smithy', icon: 'industry', actionType: 'civBuilding', targetId: 'bronze_smithy' },
      { id: 'bronze_market', label: 'Market', icon: 'market', actionType: 'civBuilding', targetId: 'market' },
      { id: 'bronze_research', label: 'Research Hall', icon: 'science', actionType: 'civBuilding', targetId: 'research_hall' },
      { id: 'bronze_wall', label: 'Mud-brick Wall', icon: 'wall', actionType: 'civBuilding', targetId: 'mudbrick_wall' },
      { id: 'bronze_chariot', label: 'Chariot Yard', icon: 'military', actionType: 'civBuilding', targetId: 'chariot_yard' },
      { id: 'bronze_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 2,
    id: 'iron_classical',
    roman: 'III',
    name: 'Iron & Classical Age',
    subtitle: 'Imperial Roads & Sea Lanes',
    hudTheme: 'stone',
    legacyTechAgeIndex: 0,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'food', label: 'Food', icon: 'food' },
      { key: 'stone', label: 'Stone', icon: 'stone' },
      { key: 'iron', label: 'Iron', icon: 'iron' },
      { key: 'gold', label: 'Gold', icon: 'gold' },
    ],
    radarLenses: [
      { id: 'imperial_roads', label: 'Imperial Roads', icon: 'road', routeKind: 'road', color: '#f59e0b' },
      { id: 'canals', label: 'Aqueducts & Canals', icon: 'canal', routeKind: 'canal', color: '#38bdf8' },
      { id: 'sea_lanes', label: 'Sea Lanes', icon: 'ship', routeKind: 'ship', color: '#0284c7' },
      { id: 'garrison', label: 'Garrison Supply', icon: 'defense', routeKind: 'defense', color: '#ef4444' },
    ],
    buildGrid: [
      { id: 'iron_road', label: 'Paved Road', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'iron_canal', label: 'Canal', icon: 'canal', actionType: 'tool', targetId: 'canal' },
      { id: 'iron_dock', label: 'Harbor Dock', icon: 'dock', actionType: 'tool', targetId: 'dock' },
      { id: 'iron_road_depot', label: 'Wagon Depot', icon: 'depot', actionType: 'tool', targetId: 'roadDepot' },
      { id: 'iron_house', label: 'Timber House', icon: 'housing', actionType: 'civBuilding', targetId: 'timber_house' },
      { id: 'iron_market', label: 'Forum Market', icon: 'market', actionType: 'civBuilding', targetId: 'market' },
      { id: 'iron_monastery', label: 'Academy', icon: 'science', actionType: 'civBuilding', targetId: 'monastery' },
      { id: 'iron_siege', label: 'Siege Workshop', icon: 'military', actionType: 'civBuilding', targetId: 'siege_workshop' },
      { id: 'iron_archery', label: 'Archery Range', icon: 'military', actionType: 'civBuilding', targetId: 'archery_range' },
      { id: 'iron_tower', label: 'Watchtower', icon: 'tower', actionType: 'civBuilding', targetId: 'watchtower' },
      { id: 'iron_gatehouse', label: 'Gatehouse', icon: 'gate', actionType: 'civBuilding', targetId: 'gatehouse' },
      { id: 'iron_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 3,
    id: 'medieval_feudal',
    roman: 'IV',
    name: 'Medieval Age',
    subtitle: 'Guild Roads & Waterways',
    hudTheme: 'iron',
    legacyTechAgeIndex: 0,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'food', label: 'Food', icon: 'food' },
      { key: 'stone', label: 'Stone', icon: 'stone' },
      { key: 'iron', label: 'Iron', icon: 'iron' },
      { key: 'gold', label: 'Gold', icon: 'gold' },
    ],
    radarLenses: [
      { id: 'guild_roads', label: 'Guild Roads', icon: 'road', routeKind: 'road', color: '#eab308' },
      { id: 'waterways', label: 'Waterways', icon: 'canal', routeKind: 'canal', color: '#38bdf8' },
      { id: 'sea_trade', label: 'Maritime Trade', icon: 'ship', routeKind: 'ship', color: '#0ea5e9' },
      { id: 'bastions', label: 'Castle Supply', icon: 'defense', routeKind: 'defense', color: '#dc2626' },
    ],
    buildGrid: [
      { id: 'med_road', label: 'Guild Road', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'med_canal', label: 'Waterway Canal', icon: 'canal', actionType: 'tool', targetId: 'canal' },
      { id: 'med_lock', label: 'Canal Lock', icon: 'lock', actionType: 'tool', targetId: 'lock' },
      { id: 'med_dock', label: 'Guild Dock', icon: 'dock', actionType: 'tool', targetId: 'dock' },
      { id: 'med_ship_depot', label: 'Shipyard', icon: 'shipDepot', actionType: 'tool', targetId: 'shipDepot' },
      { id: 'med_manor', label: 'Manor House', icon: 'housing', actionType: 'civBuilding', targetId: 'manor_house' },
      { id: 'med_watermill', label: 'Watermill', icon: 'food', actionType: 'civBuilding', targetId: 'watermill' },
      { id: 'med_blacksmith', label: 'Blacksmith', icon: 'industry', actionType: 'civBuilding', targetId: 'blacksmith' },
      { id: 'med_wall', label: 'Stone Wall', icon: 'wall', actionType: 'civBuilding', targetId: 'stone_wall' },
      { id: 'med_castle', label: 'Castle Keep', icon: 'castle', actionType: 'civBuilding', targetId: 'castle' },
      { id: 'med_armory', label: 'Gunsmith Armory', icon: 'military', actionType: 'civBuilding', targetId: 'gunsmith_armory' },
      { id: 'med_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 4,
    id: 'gunpowder_maritime',
    roman: 'V',
    name: 'Gunpowder & Maritime Age',
    subtitle: 'Sea Lanes & Star Forts',
    hudTheme: 'maritime',
    palette: { slate: '#1f2f3d', brass: '#c89a4b', parchment: '#ede2c6' },
    legacyTechAgeIndex: 0,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'food', label: 'Food', icon: 'food' },
      { key: 'iron', label: 'Iron', icon: 'iron' },
      { key: 'gold', label: 'Trade Gold', icon: 'gold' },
      { key: 'stone', label: 'Gunpowder Stone', icon: 'stone' },
    ],
    radarLenses: [
      { id: 'trade_roads', label: 'Trade Roads', icon: 'road', routeKind: 'road', color: '#d9a441' },
      { id: 'sea_lanes', label: 'Sea Lanes', icon: 'ship', routeKind: 'ship', color: '#38a3d8' },
      { id: 'canal_routes', label: 'Canal Routes', icon: 'canal', routeKind: 'canal', color: '#5eead4' },
      { id: 'bastion_perimeter', label: 'Bastion Perimeter', icon: 'bastion', routeKind: 'defense', color: '#ef4444' },
    ],
    buildGrid: [
      { id: 'gm_road', label: 'Cobble Road', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'gm_wharf', label: 'Wharf / Dock', icon: 'dock', actionType: 'tool', targetId: 'dock' },
      { id: 'gm_shipyard', label: 'Shipyard', icon: 'shipyard', actionType: 'civBuilding', targetId: 'shipyard' },
      { id: 'gm_bridge', label: 'Stone Bridge', icon: 'bridge', actionType: 'tool', targetId: 'viaduct' },
      { id: 'gm_canal', label: 'Canal', icon: 'canal', actionType: 'tool', targetId: 'canal' },
      { id: 'gm_wagon_depot', label: 'Wagon Depot', icon: 'depot', actionType: 'tool', targetId: 'roadDepot' },
      { id: 'gm_bastion', label: 'Bastion / Star Fort', icon: 'bastion', actionType: 'civBuilding', targetId: 'castle' },
      { id: 'gm_watchtower', label: 'Watchtower', icon: 'tower', actionType: 'civBuilding', targetId: 'watchtower' },
      { id: 'gm_manor', label: 'Brick Manor', icon: 'housing', actionType: 'civBuilding', targetId: 'manor_house' },
      { id: 'gm_market', label: 'Market Square', icon: 'market', actionType: 'civBuilding', targetId: 'market' },
      { id: 'gm_foundry', label: 'Gunpowder Foundry', icon: 'cannon', actionType: 'civBuilding', targetId: 'gunsmith_armory' },
      { id: 'gm_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 5,
    id: 'industrial_steam',
    roman: 'VI',
    name: 'Industrial & Steam Age',
    subtitle: 'Steam Railways & Canals',
    hudTheme: 'brass',
    legacyTechAgeIndex: 1,
    singularityStageIndex: 0,
    topResources: [
      { key: 'wood', label: 'Wood', icon: 'wood' },
      { key: 'iron', label: 'Iron', icon: 'iron' },
      { key: 'stone', label: 'Stone', icon: 'stone' },
      { key: 'gold', label: 'Gold', icon: 'gold' },
      { key: 'science', label: 'Science', icon: 'science' },
    ],
    radarLenses: [
      { id: 'steam_rail', label: 'Steam Railways', icon: 'rail', routeKind: 'rail', color: '#f97316' },
      { id: 'canals', label: 'Freight Canals', icon: 'canal', routeKind: 'canal', color: '#38bdf8' },
      { id: 'roads', label: 'Cobble Roads', icon: 'road', routeKind: 'road', color: '#eab308' },
      { id: 'sea_freight', label: 'Steam Shipping', icon: 'ship', routeKind: 'ship', color: '#0284c7' },
    ],
    buildGrid: [
      { id: 'ind_rail', label: 'Steam Rail', icon: 'rail', actionType: 'tool', targetId: 'rail' },
      { id: 'ind_station', label: 'Rail Station', icon: 'station', actionType: 'tool', targetId: 'station' },
      { id: 'ind_rail_depot', label: 'Rail Depot', icon: 'railDepot', actionType: 'tool', targetId: 'railDepot' },
      { id: 'ind_signal', label: 'Rail Signal', icon: 'signal', actionType: 'tool', targetId: 'signal' },
      { id: 'ind_road', label: 'Cobble Road', icon: 'road', actionType: 'tool', targetId: 'road' },
      { id: 'ind_canal', label: 'Freight Canal', icon: 'canal', actionType: 'tool', targetId: 'canal' },
      { id: 'ind_dock', label: 'Steam Port', icon: 'dock', actionType: 'tool', targetId: 'dock' },
      { id: 'ind_viaduct', label: 'Viaduct Bridge', icon: 'bridge', actionType: 'tool', targetId: 'viaduct' },
      { id: 'ind_apartment', label: 'Brick Apartment', icon: 'housing', actionType: 'civBuilding', targetId: 'brick_apartment' },
      { id: 'ind_factory', label: 'Armor Factory', icon: 'military', actionType: 'civBuilding', targetId: 'siege_tank_factory' },
      { id: 'ind_fund', label: 'Fund Industry', icon: 'industry', actionType: 'tool', targetId: 'fundIndustry' },
      { id: 'ind_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 6,
    id: 'modern_information',
    roman: 'VII',
    name: 'Modern & Information Age',
    subtitle: 'Highways, Electric Rail, Air Freight & Data Networks',
    hudTheme: 'steel',
    legacyTechAgeIndex: 4,
    singularityStageIndex: 2,
    topResources: [
      { key: 'oil', label: 'Oil', icon: 'oil' },
      { key: 'iron', label: 'Iron', icon: 'iron' },
      { key: 'science', label: 'Science', icon: 'science' },
      { key: 'compute', label: 'Compute', icon: 'compute' },
      { key: 'money', label: 'Treasury', icon: 'money' },
    ],
    radarLenses: [
      { id: 'express_rail', label: 'High-Speed Rail', icon: 'rail', routeKind: 'rail', color: '#fb923c' },
      { id: 'highways', label: 'Smart Highways', icon: 'road', routeKind: 'road', color: '#facc15' },
      { id: 'air_corridors', label: 'Air Corridors', icon: 'air', routeKind: 'air', color: '#c084fc' },
      { id: 'utility_grid', label: 'Power & Fibre', icon: 'utility', routeKind: 'utility', color: '#22d3ee' },
    ],
    buildGrid: [
      { id: 'sil_rail', label: 'High-Speed Rail', icon: 'rail', actionType: 'tool', targetId: 'rail' },
      { id: 'sil_highway', label: 'Smart Highway', icon: 'highway', actionType: 'tool', targetId: 'highway' },
      { id: 'sil_interchange', label: 'Interchange', icon: 'interchange', actionType: 'tool', targetId: 'interchange' },
      { id: 'sil_station', label: 'Transit Hub', icon: 'station', actionType: 'tool', targetId: 'station' },
      { id: 'sil_intl_airport', label: 'Intl Airport', icon: 'airport', actionType: 'tool', targetId: 'intlAirport' },
      { id: 'sil_conduit', label: 'Freight Conduit', icon: 'conduit', actionType: 'tool', targetId: 'conduit' },
      { id: 'sil_utility', label: 'Power & Fibre', icon: 'utility', actionType: 'tool', targetId: 'utility_link' },
      { id: 'sil_city_bldg', label: 'City District', icon: 'city', actionType: 'tool', targetId: 'cityBuilding' },
      { id: 'sil_collider', label: 'Supercollider', icon: 'science', actionType: 'civBuilding', targetId: 'wonder_supercollider' },
      { id: 'sil_silo', label: 'Missile Silo', icon: 'defense', actionType: 'civBuilding', targetId: 'missile_silo' },
      { id: 'sil_rail_depot', label: 'Automated Depot', icon: 'railDepot', actionType: 'tool', targetId: 'railDepot' },
      { id: 'sil_demolish', label: 'Demolish', icon: 'demolish', actionType: 'tool', targetId: 'demolish' },
    ],
  },
  {
    index: 7,
    id: 'ai_singularity',
    roman: 'VIII',
    name: 'AI & Singularity Age',
    subtitle: 'Maglev & Autonomous Logistics',
    hudTheme: 'glass',
    legacyTechAgeIndex: 5,
    singularityStageIndex: 4,
    topResources: [
      { key: 'compute', label: 'Compute', icon: 'compute' },
      { key: 'science', label: 'Science', icon: 'science' },
      { key: 'oil', label: 'Oil', icon: 'oil' },
      { key: 'gold', label: 'Gold', icon: 'gold' },
      { key: 'money', label: 'Treasury', icon: 'money' },
    ],
    radarLenses: [
      { id: 'maglev', label: 'Maglev Spine', icon: 'maglev', routeKind: 'maglev', color: '#22d3ee' },
      { id: 'autonomous_air', label: 'Drone & VTOL', icon: 'air', routeKind: 'air', color: '#a855f7' },
      { id: 'hyper_conduit', label: 'Conduits & Grid', icon: 'utility', routeKind: 'conduit', color: '#34d399' },
      { id: 'orbital_defense', label: 'Autonomous Grid', icon: 'defense', routeKind: 'defense', color: '#f43f5e' },
    ],
    buildGrid: [
      { id: 'ai_maglev', label: 'Maglev Line', icon: 'maglevI', actionType: 'tool', targetId: 'rail' },
      { id: 'ai_station', label: 'Maglev Terminal', icon: 'maglevTerminalI', actionType: 'tool', targetId: 'station' },
      { id: 'ai_depot', label: 'Maglev Depot', icon: 'maglevDepotI', actionType: 'tool', targetId: 'railDepot' },
      { id: 'ai_vertiport', label: 'Vertiport', icon: 'vertiportI', actionType: 'tool', targetId: 'vertiport' },
      { id: 'ai_conduit', label: 'Hyper Conduit', icon: 'hyperConduitI', actionType: 'tool', targetId: 'conduit' },
      { id: 'ai_utility', label: 'Quantum Grid', icon: 'quantumGridI', actionType: 'tool', targetId: 'utility_link' },
      { id: 'ai_arcology', label: 'Fusion Arcology', icon: 'arcologyI', actionType: 'civBuilding', targetId: 'arcology' },
      { id: 'ai_drone_hangar', label: 'Drone Hangar', icon: 'droneI', actionType: 'civBuilding', targetId: 'drone_hangar' },
      { id: 'ai_core', label: 'Singularity Core', icon: 'singularityCoreI', actionType: 'civBuilding', targetId: 'singularity_core_site' },
      { id: 'ai_signal', label: 'AI Traffic Grid', icon: 'aiSignalI', actionType: 'tool', targetId: 'signal' },
      { id: 'ai_viaduct', label: 'Orbital Viaduct', icon: 'orbitalViaductI', actionType: 'tool', targetId: 'viaduct' },
      { id: 'ai_demolish', label: 'Deconstruct', icon: 'deconstructI', actionType: 'tool', targetId: 'demolish' },
    ],
  },
]);

/** Fast lookup map from canonical era ID to frozen era spec. */
export const ERA_BY_ID = Object.freeze(
  Object.fromEntries(ERA_REGISTRY.map((era) => [era.id, era]))
);

/** Legacy 6-age TECH_AGES index (0..5) -> canonical 8-era index (4..7). */
/** Resolve any canonical id or legacy alias to its frozen spec (or null). */
function specById(id) {
  const n = normalizeEraId(id);
  return n ? ERA_BY_ID[n] : null;
}

const LEGACY_TECH_AGE_TO_ERA_INDEX = Object.freeze([4, 5, 6, 6, 6, 7]);

/** 6-epoch HISTORY_10K_ERAS id -> canonical 8-era index. */
const HISTORY_10K_TO_ERA_INDEX = Object.freeze({
  neolithic_wilderness: 0,
  bronze_iron_age: 1,
  industrial_revolution: 5,
  modern_logistics: 6,
  silicon_robotics: 6,
  singularity_epoch: 7,
});

/** 5-stage SINGULARITY_STAGES index (0..4) -> canonical 8-era index (4..7). */
const SINGULARITY_STAGE_TO_ERA_INDEX = Object.freeze([5, 6, 6, 7, 7]);

/**
 * Resolve an era spec by canonical ID string or numeric index (clamped to 0..7).
 * Falls back to Era 0 (`stone_age`) for invalid or missing inputs.
 * @param {string|number|{id?:string,index?:number}|null|undefined} idOrIndex
 */
export function getEraSpec(idOrIndex) {
  if (idOrIndex && typeof idOrIndex === 'object') {
    if (typeof idOrIndex.id === 'string' && specById(idOrIndex.id)) {
      return specById(idOrIndex.id);
    }
    if (idOrIndex.index != null) {
      return getEraSpec(idOrIndex.index);
    }
    return ERA_REGISTRY[0];
  }
  if (typeof idOrIndex === 'string') {
    if (specById(idOrIndex)) return specById(idOrIndex);
    if (idOrIndex.trim() !== '') {
      const parsed = Number(idOrIndex);
      if (Number.isFinite(parsed)) {
        const idx = Math.max(0, Math.min(ERA_REGISTRY.length - 1, Math.trunc(parsed)));
        return ERA_REGISTRY[idx];
      }
    }
    return ERA_REGISTRY[0];
  }
  if (typeof idOrIndex === 'number' && Number.isFinite(idOrIndex)) {
    const idx = Math.max(0, Math.min(ERA_REGISTRY.length - 1, Math.trunc(idOrIndex)));
    return ERA_REGISTRY[idx];
  }
  return ERA_REGISTRY[0];
}

/**
 * Map a legacy 6-age `TECH_AGES` index (0..5) or age ID to the canonical 8-era spec.
 * @param {number|string} ageIndex
 */
export function mapLegacyTechAgeToEra(ageIndex) {
  let idx = 0;
  if (typeof ageIndex === 'string') {
    const match = TECH_AGES.find((a) => a.id === ageIndex);
    if (match) {
      idx = match.index;
    } else if (ageIndex.trim() !== '' && Number.isFinite(Number(ageIndex))) {
      idx = Math.trunc(Number(ageIndex));
    }
  } else if (typeof ageIndex === 'number' && Number.isFinite(ageIndex)) {
    idx = Math.trunc(ageIndex);
  }
  const clamped = Math.max(0, Math.min(LEGACY_TECH_AGE_TO_ERA_INDEX.length - 1, idx));
  return ERA_REGISTRY[LEGACY_TECH_AGE_TO_ERA_INDEX[clamped]];
}

/** Resolve a historical/calendar year to a canonical 8-era spec via `eraTable.js` thresholds. */
function eraForYear(year) {
  return ERA_REGISTRY[eraIndexForYear(year)] || ERA_REGISTRY[0];
}

/** Find the player civilization faction in `state.civFactions` (if any). */
function findPlayerFaction(state) {
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : null;
  if (!factions || !factions.length) return null;
  return factions.find((f) => f && f.isPlayer)
    || factions.find((f) => f && f.id === 1)
    || factions[0]
    || null;
}

/**
 * Resolve the canonical era spec from a live `game` or `game.state` object.
 * Priority:
 *   1. Player `civFactions` entry (`eraId` or `eraIndex`)
 *   2. Direct `state.eraId` or `state.eraIndex`
 *   3. `state.history10k` (`eraId` / `historicalYear`)
 *   4. `state.singularity` (`achieved` / `stageIndex` / `unlockedStages`)
 *   5. `state.research` (legacy tech tree `unlocked` / `ageIndex`)
 *   6. `state.date.year` fallback
 *   7. Default Era 0 (`stone_age`)
 *
 * Never throws on empty, partial, or null states.
 * @param {any} state
 */
export function getEraSpecForState(state) {
  const s = (state && typeof state === 'object' && state.state && typeof state.state === 'object')
    ? state.state
    : (state && typeof state === 'object' ? state : null);
  if (!s) return ERA_REGISTRY[0];

  // 1. Player Civ-RTS faction era (primary canonical source)
  const pf = findPlayerFaction(s);
  if (pf) {
    if (typeof pf.eraId === 'string' && specById(pf.eraId)) {
      return specById(pf.eraId);
    }
    if (pf.eraIndex != null && pf.eraIndex !== '' && Number.isFinite(Number(pf.eraIndex))) {
      return getEraSpec(Number(pf.eraIndex));
    }
  }

  // 2. Direct state era override
  if (typeof s.eraId === 'string' && specById(s.eraId)) {
    return specById(s.eraId);
  }
  if (s.eraIndex != null && s.eraIndex !== '' && Number.isFinite(Number(s.eraIndex))) {
    return getEraSpec(Number(s.eraIndex));
  }

  // 3. 10,000-year History campaign state
  const h10 = s.history10k && typeof s.history10k === 'object' ? s.history10k : null;
  if (h10 && (h10.enabled || h10.eraId || Number.isFinite(Number(h10.historicalYear)))) {
    if (Number.isFinite(Number(h10.historicalYear))) {
      return eraForYear(Number(h10.historicalYear));
    }
    if (typeof h10.eraId === 'string' && specById(h10.eraId)) {
      return specById(h10.eraId);
    }
    if (typeof h10.eraId === 'string' && HISTORY_10K_TO_ERA_INDEX[h10.eraId] !== undefined) {
      return ERA_REGISTRY[HISTORY_10K_TO_ERA_INDEX[h10.eraId]];
    }
  }

  // 4. Singularity endgame progression
  const sg = s.singularity && typeof s.singularity === 'object' ? s.singularity : null;
  if (sg) {
    if (sg.achieved) return ERA_REGISTRY[7];
    const hasStage = (sg.stageIndex != null && Number.isFinite(Number(sg.stageIndex)) && Number(sg.stageIndex) > 0)
      || (Array.isArray(sg.unlockedStages) && sg.unlockedStages.length > 0);
    if (hasStage) {
      const stageRaw = Number.isFinite(Number(sg.stageIndex))
        ? Math.trunc(Number(sg.stageIndex))
        : (Array.isArray(sg.unlockedStages) ? sg.unlockedStages.length : 0);
      const clamped = Math.max(0, Math.min(SINGULARITY_STAGE_TO_ERA_INDEX.length - 1, stageRaw));
      return ERA_REGISTRY[SINGULARITY_STAGE_TO_ERA_INDEX[clamped]];
    }
  }

  // 5. Legacy Tech Tree research progression
  const research = s.research && typeof s.research === 'object' ? s.research : null;
  if (research) {
    if (research.ageIndex != null && research.ageIndex !== '' && Number.isFinite(Number(research.ageIndex))) {
      return mapLegacyTechAgeToEra(Number(research.ageIndex));
    }
    if (Array.isArray(research.unlocked) && research.unlocked.length > 0) {
      let maxTier = 0;
      for (let i = 0; i < research.unlocked.length; i++) {
        const tech = TECH_BY_ID[research.unlocked[i]];
        if (tech && typeof tech.tier === 'number' && tech.tier > maxTier) {
          maxTier = tech.tier;
        }
      }
      return mapLegacyTechAgeToEra(maxTier);
    }
  }

  // 6. Calendar year fallback (transport-only saves)
  const year = s.date && typeof s.date === 'object' ? Number(s.date.year) : NaN;
  if (Number.isFinite(year)) {
    return eraForYear(year);
  }

  return ERA_REGISTRY[0];
}

/**
 * Return the 4 Transport Route Radar lenses for the given era ID or index.
 * @param {string|number|{id?:string,index?:number}|null|undefined} idOrIndex
 */
export function getEraRadarLenses(idOrIndex) {
  return getEraSpec(idOrIndex).radarLenses;
}

/**
 * Return the 12 items (4x3 grid) for the given era ID or index.
 * @param {string|number|{id?:string,index?:number}|null|undefined} idOrIndex
 */
export function getEraBuildGrid(idOrIndex) {
  return getEraSpec(idOrIndex).buildGrid;
}

/** Alias: resolve the canonical era spec from live game/state (accepts legacy aliases). */
export const resolveEraSpec = getEraSpecForState;
