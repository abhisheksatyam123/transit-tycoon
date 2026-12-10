/** Pure data -> model-id mapping for every kind the canvas object layers draw. Tables are exported so tests can iterate the config catalogs. */
import { TREE_KINDS } from './library.js';

/** city building style -> cb_<kind> */
export const CITY_STYLE_KIND: Record<string, string> = {
  villa: 'house_pitched', duplex: 'house_pitched', terraced: 'house_row', courtyard: 'house_flat', apartments: 'apts', tower_res: 'tower', sky_res: 'tower', arcology_spire: 'spire',
  shop: 'shop', retail: 'shop', bakery: 'shop', mall: 'mall', office: 'office', skyscraper: 'tower', park: 'park', clinic: 'hospital', hospital: 'hospital', school: 'school',
  city_hall: 'civic', police_hq: 'civic', police_station: 'civic', fire_station: 'civic', post_office: 'civic', technical_services_office: 'civic',
  art_museum: 'culture', concert_hall: 'culture', stadium: 'stadium', cinema_plaza: 'culture', boutique_hotel: 'hotel', grand_hotel: 'hotel', resort_spa: 'hotel', night_market: 'market',
  science_lab: 'tech', data_center: 'tech', ai_data_center: 'tech', observatory: 'obs', university: 'civic', research_lab: 'tech', tech_campus: 'tech', robotics_factory: 'tech', automation_hub: 'tech', tech_fab: 'tech',
  workshop: 'shed', warehouse: 'shed', distribution_office: 'shed', repair_workshop: 'shed', construction_office: 'shed', rail_construction_office: 'shed', customs_house: 'civic', gas_station: 'shed', open_storage: 'yard', aggregate_yard: 'yard',
  factory_auto: 'factory', factory_food: 'factory', fabric_clothes_factory: 'factory', brickworks: 'factory', cement_mill: 'factory', concrete_plant: 'factory', asphalt_plant: 'factory', sawmill_plant: 'factory', steel_mill: 'plant', smelter: 'plant',
  chemical_plant: 'plant', recycling_plant: 'plant', coal_power_plant: 'plant', heating_plant: 'plant', heat_exchanger: 'plant', sewage_plant: 'plant', fuel_refinery: 'tanks', fuel_depot: 'tanks', liquid_tank_farm: 'tanks', oil_pumpjack: 'tanks',
  grain_silo: 'silo', greenhouse: 'greenhouse', farm: 'farm', solar_plant: 'solar', wind_turbine: 'wind', substation: 'shed', water_pump: 'watertower', water_tower: 'watertower',
  mine_iron: 'mine', mine_bauxite: 'mine', mine_coal: 'mine', gravel_quarry: 'mine', logging_camp: 'yard',
};
/** archetypes whose body height follows floors (others scale uniformly) */
export const CITY_TALL = new Set(['house_pitched', 'house_row', 'house_flat', 'apts', 'tower', 'office', 'shop', 'mall', 'hospital', 'school', 'civic', 'culture', 'hotel', 'spire', 'tech']);
export function cityModelId(style: string | null | undefined, category: string | undefined, floors: number): string {
  let k = (style && CITY_STYLE_KIND[style]) || '';
  if (!k) k = category === 'park' || floors === 0 ? 'park' : category === 'industrial' ? 'shed' : category === 'commercial' ? 'shop' : category === 'office' ? 'office' : 'apts';
  return k.startsWith('house_') ? k : 'cb_' + k;
}
export const isTallModel = (id: string): boolean => id.startsWith('house_') ? true : CITY_TALL.has(id.slice(3));

/** industry type id -> [ind_<kind>, tint hex or null] */
export const INDUSTRY_KIT: Record<string, [string, string | null]> = {
  coal_mine: ['coalmine', null], power_station: ['power', null], forest: ['forest', null], sawmill: ['sawmill', null], oil_wells: ['oil', null], refinery: ['refinery', null], farm: ['farm', null],
  factory: ['factory', null], iron_mine: ['ironmine', null], steel_mill: ['steel', null], bank: ['bank', null], quarry: ['quarry', null], paper_mill: ['paper', null], printing_works: ['printing', null],
  building_materials: ['bmat', null], food_plant: ['food', null], water_supply: ['water', null], water_tower: ['water', '#cfd8e0'], rubber_plantation: ['plantation', null], fruit_plantation: ['plantation', '#ffd0a0'],
  maize_farm: ['farm', '#e8d070'], copper_mine: ['ironmine', '#b0d0a0'], diamond_mine: ['quarry', '#c8e8ff'], lumber_mill: ['sawmill', null], factory_tropic: ['factory', '#f0d8a0'], food_plant_tropic: ['food', null], bank_tropic: ['bank', '#f0e0b0'],
  cotton_candy_forest: ['candy', null], sweet_factory: ['toyfac', null], plastic_fountains: ['toyplain', null], toffee_quarry: ['quarry', '#c88a50'], cola_wells: ['cola', null], fizzy_drink_factory: ['toyfac', '#a0e8ff'],
  bubble_generator: ['toyplain', '#d0f0ff'], battery_farm: ['battery', null], toy_factory: ['toyfac', null], toy_shop: ['toyfac', '#ffe08a'], sugar_mine: ['sugar', null],
};
export function industryModel(typeId: string | undefined): [string, string | null] {
  const e = typeId ? INDUSTRY_KIT[typeId] : undefined;
  return e ? ['ind_' + e[0], e[1]] : ['ind_factory', null];
}

/** nation building id -> model id (early eras use wood/thatch kits, later eras reuse the industry/city kits) */
export const NATION_KIT: Record<string, string> = {
  timber_camp: 'na_camp', flint_quarry: 'na_pit', clay_pit: 'na_pit', mudbrick_huts: 'na_huts', elder_circle: 'na_circle', grain_farm: 'na_farm', water_well: 'na_well', copper_mine: 'na_shaft', bronze_foundry: 'na_forge',
  stone_granary: 'na_granary', sawmill: 'na_workshop', brickworks: 'na_workshop', village_market: 'na_market', storage_yard: 'na_yard', coal_shaft: 'na_shaft', iron_mine: 'na_shaft', masonry_school: 'na_school',
  coal_power_plant: 'ind_power', water_pump_tower: 'cb_watertower', bakery_food_factory: 'na_workshop', blast_furnace: 'ind_steel', brick_apartments: 'cb_apts', technical_university: 'cb_civic', steel_mill: 'ind_steel', concrete_plant: 'cb_factory',
  vehicle_factory: 'ind_factory', district_heating_plant: 'cb_plant', fire_station: 'cb_civic', construction_office: 'cb_shed', border_customs_house: 'cb_civic', oil_derrick: 'ind_oil', oil_refinery: 'ind_refinery', prefab_panel_block: 'cb_apts',
  research_institute: 'cb_tech', power_substation: 'cb_shed', oil_power_plant: 'ind_power', prefab_factory: 'ind_factory', consumer_goods_factory: 'ind_factory', water_treatment_plant: 'cb_plant', municipal_hospital: 'cb_hospital',
  bauxite_mine: 'ind_ironmine', fuel_station: 'cb_tanks', chemical_plant: 'cb_plant', uranium_mine: 'ind_ironmine', modern_highrise: 'cb_tower', nuclear_research_lab: 'cb_tech', electronics_fab: 'cb_tech', nuclear_power_plant: 'ind_power',
  aluminum_smelter: 'ind_steel', solar_wind_farm: 'cb_solar',
};
export const NATION_TALL = new Set(['brick_apartments', 'technical_university', 'prefab_panel_block', 'research_institute', 'municipal_hospital', 'modern_highrise', 'nuclear_research_lab', 'electronics_fab', 'fire_station', 'border_customs_house']);
export function nationModel(id: string): string { return NATION_KIT[id] || 'na_workshop'; }

/** airport layout part -> model */
export const AIRPORT_PART_MODEL: Record<string, string> = { terminal: 'ap_terminal', tower: 'ap_tower', hangar: 'ap_hangar', runway: 'ap_runway', runwayDep: 'ap_runway', apron: 'ap_apron', helipad: 'ap_helipad', vertipad: 'ap_vertipad' };

/** station tile -> model id (null = nothing to draw) */
export function stationModelId(b: { kind?: string; part?: string; style?: string; metro?: boolean }): string | null {
  switch (b.kind) {
    case 'rail': return b.metro ? 'metro' : b.style === 'brick' || b.style === 'modern' || b.style === 'shed' ? 'raillarge' : 'rail';
    case 'bus': return 'bus'; case 'truck': return 'truck'; case 'tram': return 'tram';
    case 'dock': return 'dock'; case 'waypoint': return 'waypoint'; case 'buoy': return 'buoy';
    case 'airport': return (b.part && AIRPORT_PART_MODEL[b.part]) || 'ap_apron';
    default: return 'rail';
  }
}
export const STATION_KINDS = ['rail', 'bus', 'truck', 'tram', 'dock', 'waypoint', 'buoy', 'airport'];
export function depotModelId(kind: string | undefined): string { return kind === 'ship' ? 'depot_ship' : kind === 'air' ? 'ap_hangar' : kind === 'road' ? 'depot_road' : 'depot_rail'; }

/** tree kind for a tile: mirrors treeSvg.treeKindFor (temperate hash pick or planted species) */
const TEMPERATE = ['broadleaf', 'conifer', 'birch', 'conifer', 'broadleaf', 'poplar', 'broadleaf', 'birch', 'conifer'];
export function treeKind(seed: number, species: number | undefined, climate: string): string {
  if (climate === 'tropic') return seed % 3 === 0 ? 'broadleaf' : 'palm';
  if (climate === 'desert') return 'cactus';
  if (climate === 'arctic') return 'conifer';
  if (climate === 'toyland') return 'toy';
  if (species !== undefined) return TEMPERATE[(((species | 0) % 9) + 9) % 9];
  const m = seed % 10;
  return m < 4 ? 'broadleaf' : m < 7 ? 'conifer' : m < 9 ? 'birch' : 'poplar';
}
export const treeModelId = (kind: string, season: string): string => 'tree_' + ((TREE_KINDS as readonly string[]).includes(kind) ? kind : 'broadleaf') + '_' + season;

export const DEPOSIT_TINT: Record<string, [string, string]> = {
  stone: ['dep_rock', '#9a968e'], coal: ['dep_rock', '#3a3a3e'], iron: ['dep_rock', '#a0553a'], copper: ['dep_rock', '#4f9a7a'], uranium: ['dep_rock', '#7fd04a'], bauxite: ['dep_rock', '#c0603a'],
  clay: ['dep_mound', '#c27a50'], oil: ['dep_pool', '#ffffff'], fertile: ['dep_patch', '#ffffff'],
};
export function depositModel(type: string): [string, string] | null { return type === 'timber' ? null : DEPOSIT_TINT[type] || ['dep_rock', '#9a968e']; }
