/** Vehicle model -> render family (pure; mirrors the canvas tables in sprites/trains.js, sprites/vehicles.js, svg/vehicles/vehicleSvg.js). */
import { MODEL_BY_ID } from '../../config/vehicles.js';

export const ENGINE_FAMILY: Record<string, string> = {
  eng_puffer: 'loco_steam', eng_ploddy_choo: 'loco_steam', eng_powernaut_choo: 'loco_steam', eng_mighty_choo: 'loco_steam', eng_comet: 'loco_steam',
  eng_thunder: 'loco_diesel', eng_twin_thunder: 'loco_diesel', eng_powernaut_diesel: 'loco_diesel', eng_ploddy_diesel: 'loco_diesel', eng_arrow: 'loco_diesel',
  eng_volt: 'loco_electric', eng_spark: 'loco_electric', eng_heavy_freight: 'loco_electric', eng_metro_emu: 'loco_metro',
  eng_bolt: 'loco_metro', eng_shinkansen: 'loco_metro', eng_mono_x2001: 'loco_metro', eng_mono_z99: 'loco_metro', eng_mono_z1: 'loco_metro',
  eng_maglev_lev1: 'loco_maglev', eng_maglev_lev2: 'loco_maglev', eng_maglev_lev3: 'loco_maglev', eng_maglev_x: 'loco_maglev', eng_ai_maglev: 'loco_maglev',
};
const LIQUID_W = new Set(['wag_tanker', 'wag_water', 'wag_cola', 'wag_plastic']);
const LIQUID_C = new Set(['OIL', 'WATER', 'COLA', 'PLASTIC']);
const VAN_W = new Set(['wag_box', 'wag_crate', 'wag_fruit', 'wag_toys', 'wag_sweets', 'wag_batteries', 'wag_fizzy', 'wag_candyfloss', 'wag_toffee', 'wag_bubbles', 'wag_diamonds', 'wag_rubber']);
const VAN_C = new Set(['GOOD', 'FOOD', 'PAPR', 'FRUIT', 'TOYS', 'SWEETS', 'BATTERIES', 'FIZZY_DRINKS', 'CANDYFLOSS', 'TOFFEE', 'BUBBLES', 'DIAMONDS', 'RUBBER']);
const FLAT_C = new Set(['WOOD', 'STEL', 'BRICKS', 'PREFAB', 'CONCRETE', 'BOARDS', 'LUMBER']);
const TRUCK_BODY: Record<string, string> = { trk_tanker: 'tank', trk_bulk: 'bulk', trk_log: 'logs', trk_goods: 'box', trk_mail: 'box', trk_steel: 'flat', trk_cattle: 'cattle', trk_heavy: 'flat', trk_armoured: 'box', pack_mule: 'cattle', bullock_cart: 'cattle', ox_wagon: 'cattle',
  trk_water: 'tank', trk_cola: 'tank', trk_plastic: 'tank', trk_concrete_mixer: 'tank', trk_steel_flatbed: 'flat', trk_container_semi: 'flat', trk_food: 'box', trk_reefer_food: 'box', trk_ev_courier: 'box', trk_robo_hauler: 'box', trk_toys: 'box', trk_batteries: 'box', trk_sweets: 'box', trk_fruit: 'box', trk_mining_dumper: 'bulk' };

export const FAMILY_LIST = [
  'loco_steam', 'loco_diesel', 'loco_electric', 'loco_metro', 'loco_maglev',
  'wag_pass', 'wag_mail', 'wag_hopper', 'wag_tank', 'wag_flat', 'wag_box', 'wag_cattle', 'wag_metro',
  'bus_city', 'bus_express', 'bus_artic_a', 'bus_artic_b', 'tram', 'tram_artic_b',
  'truck_box', 'truck_bulk', 'truck_tank', 'truck_logs', 'truck_flat', 'truck_cattle', 'truck_tractor', 'truck_trailer', 'truck_trailer_tank',
  'cart_ox', 'cart_mule', 'cart_horse',
  'ship_ferry', 'ship_cargo', 'ship_tanker', 'ship_hydrofoil', 'ship_raft',
  'air_prop', 'air_jet', 'air_wide', 'air_heli', 'air_evtol',
] as const;
export type Family = (typeof FAMILY_LIST)[number];

function truckBody(mid: string, cargo: string | null | undefined): string {
  return TRUCK_BODY[mid] || (cargo === 'WOOD' ? 'logs' : cargo === 'LVST' ? 'cattle' : cargo === 'OIL' ? 'tank' : 'bulk');
}

/** Family of a catalog model for a given (optional) cargo; throws nothing: unknown ids fall back per kind. `artic` = part index. */
export function modelFamily(mid: string, cargo?: string | null, artic?: number): Family {
  const m: any = (MODEL_BY_ID as any)[mid];
  const kind = m ? m.kind : '';
  if (kind === 'engine') return (ENGINE_FAMILY[mid] as Family) || 'loco_diesel';
  if (kind === 'wagon') {
    if (mid === 'wag_coach' || mid === 'wag_mono_pass' || mid === 'wag_maglev_pass') return mid === 'wag_coach' ? 'wag_pass' : 'wag_metro';
    if (mid === 'wag_mail') return 'wag_mail';
    if (mid === 'wag_cattle') return 'wag_cattle';
    if (LIQUID_W.has(mid) || (!m && LIQUID_C.has(cargo || ''))) return 'wag_tank';
    if (VAN_W.has(mid) || mid === 'wag_maglev_goods' || mid === 'wag_mono_goods') return 'wag_box';
    if (mid === 'wag_flat' || mid === 'wag_stone' || mid === 'wag_steel') return 'wag_flat';
    return 'wag_hopper';
  }
  if (kind === 'bus') {
    if (mid === 'horse_cart') return 'cart_horse';
    if (m && m.parts) return artic ? 'bus_artic_b' : 'bus_artic_a';
    return mid === 'bus_express' || mid === 'bus_express_coach' || mid === 'bus_modern' || mid === 'bus_hydrogen' ? 'bus_express' : 'bus_city';
  }
  if (kind === 'tram') return m && m.parts && artic ? 'tram_artic_b' : 'tram';
  if (kind === 'truck') {
    if (mid === 'pack_mule') return 'cart_mule';
    if (mid === 'bullock_cart' || mid === 'ox_wagon') return 'cart_ox';
    const body = truckBody(mid, cargo);
    if (m && m.parts) return artic ? (body === 'tank' ? 'truck_trailer_tank' : 'truck_trailer') : 'truck_tractor';
    return ('truck_' + body) as Family;
  }
  if (kind === 'ship') return mid === 'ship_oiltanker' ? 'ship_tanker' : mid === 'ship_ferry' ? 'ship_ferry' : mid === 'ship_hydrofoil' ? 'ship_hydrofoil' : 'ship_cargo';
  if (kind === 'aircraft') {
    if (m.shape === 'evtol' || m.shape === 'drone') return 'air_evtol';
    if (m.helicopter) return 'air_heli';
    return m.shape === 'widebody' ? 'air_wide' : m.shape === 'jet' ? 'air_jet' : 'air_prop';
  }
  return 'bus_city';
}

/** Family for a renderer segment (collectVehicles shape). */
export function familyOfSeg(s: any): Family {
  const v = s._info, mid: string = (v && v.modelId) || s._model || '';
  const part = s.part;
  if (part === 'loco') return v && (v.metroLine || v.livery) ? 'loco_metro' : modelFamily(mid) .startsWith('loco') ? modelFamily(mid) : 'loco_diesel';
  if (part === 'wagon') return v && (v.metroLine || v.livery) ? 'wag_metro' : wagonFam(mid, s.cargoId);
  if (part === 'ship') return mid ? modelFamily(mid) : 'ship_raft';
  if (part === 'aircraft') return mid ? modelFamily(mid) : 'air_jet';
  if (part === 'bus' && v && v.roadType === 'tram') return mid ? modelFamily(mid, null, s.artic) : 'tram';
  if (part === 'bus') return !mid || !(MODEL_BY_ID as any)[mid] ? 'bus_city' : modelFamily(mid, null, s.artic);
  const f = mid && (MODEL_BY_ID as any)[mid] ? modelFamily(mid, s.cargoId, s.artic) : (('truck_' + truckBody('', s.cargoId)) as Family);
  return f.startsWith('truck') || f.startsWith('cart') ? f : 'truck_bulk';
}

function wagonFam(mid: string, cargo: string | null | undefined): Family {
  if ((MODEL_BY_ID as any)[mid]) return modelFamily(mid, cargo);
  if (LIQUID_C.has(cargo || '')) return 'wag_tank';
  if (cargo === 'PASS') return 'wag_pass';
  if (cargo === 'MAIL') return 'wag_mail';
  if (cargo === 'LVST') return 'wag_cattle';
  if (VAN_C.has(cargo || '')) return 'wag_box';
  if (FLAT_C.has(cargo || '')) return 'wag_flat';
  return 'wag_hopper';
}

/** Heading in three yaw (rotation about +Y) from the canvas tile-space angle (0 = +x/E, pi/2 = +y/S): forward = (cos a, 0, sin a). */
export function yawFromAng(ang: number): number { return -ang; }
const BIT_ANG: Record<number, number> = { 2: 0, 4: Math.PI / 2, 8: Math.PI, 1: -Math.PI / 2 };
export function angOf(s: { ang?: number; _pang?: number; _gang?: number; dir?: number }): number {
  if (s._gang !== undefined) return s._gang;
  if (s._pang !== undefined && Number.isFinite(s._pang)) return s._pang;
  if (s.ang !== undefined && Number.isFinite(s.ang)) return s.ang;
  return BIT_ANG[s.dir ?? 2] ?? 0;
}
