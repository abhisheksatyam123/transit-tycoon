/**
 * Art Track C: Pure-code SVG art for Era Logistics Vehicles, Material/Resource Cargo Badges,
 * and Citizen Education Tier Icons in the "Railhead Dispatch" architectural drafting style.
 *
 * Constraints:
 *  - 100% pure-code inline SVG strings (ZERO raster data URIs, ZERO external URLs, ZERO Math.random).
 *  - Deterministic, crisp vector geometry at any DPR.
 *
 * Exports:
 *  - NATION_LOGISTICS_VEHICLE_IDS
 *  - getNationVehicleSvg(vehicleId)
 *  - NATION_RESOURCE_ICON_IDS
 *  - getResourceCargoSvg(resourceId)
 *  - getCitizenTierIconSvg(tier)
 */

const PALETTE = Object.freeze({
  castIron: '#1c1a17',
  elevated: '#23201c',
  deep: '#141311',
  cream: '#f3ede0',
  muted: '#a69d8f',
  brass: '#e0a12b',
  brassDark: '#b87a1c',
  brassLight: '#f2c66d',
  vermilion: '#d94826',
  vermilionDark: '#9e2f16',
  signalGreen: '#2e9b63',
  signalGreenDark: '#1f6e45',
  stoneLight: '#8c8376',
  stoneMid: '#5c5246',
  stoneDark: '#3a332b',
  ochre: '#c78a3b',
  terracotta: '#b85322',
  timber: '#8c4a1c',
  timberLight: '#b56527',
  slateBlue: '#4d708a',
  mineralOlive: '#7a8a46',
});

/** Ordered list of all 10 era logistics vehicles (Stone Age -> Modern Age). */
export const NATION_LOGISTICS_VEHICLE_IDS = Object.freeze([
  'hand_cart',
  'ox_wagon',
  'river_barge',
  'steam_traction',
  'coal_lorry',
  'dump_truck',
  'concrete_mixer',
  'heavy_crane',
  'panel_transporter',
  'electric_freight',
]);

/** Ordered list of all 22 raw and refined nation material/resource cargo IDs. */
export const NATION_RESOURCE_ICON_IDS = Object.freeze([
  'timber',
  'stone',
  'clay',
  'food',
  'copper_ore',
  'bronze',
  'coal',
  'iron_ore',
  'steel',
  'bricks',
  'concrete',
  'oil',
  'fuel',
  'uranium',
  'electronics',
  'prefab_panels',
  'vehicles',
  'consumer_goods',
  'electricity',
  'bauxite',
  'aluminum',
  'chemicals',
]);

const RESOURCE_ALIASES = Object.freeze({
  timber: 'timber',
  wood: 'timber',
  logs: 'timber',
  lumber: 'timber',
  stone: 'stone',
  rock: 'stone',
  clay: 'clay',
  food: 'food',
  grain: 'food',
  crops: 'food',
  wheat: 'food',
  copper_ore: 'copper_ore',
  copper: 'copper_ore',
  bronze: 'bronze',
  coal: 'coal',
  iron_ore: 'iron_ore',
  iron: 'iron_ore',
  pig_iron: 'pig_iron',
  cast_iron: 'pig_iron',
  iron_ingot: 'pig_iron',
  steel: 'steel',
  bricks: 'bricks',
  brick: 'bricks',
  concrete: 'concrete',
  cement: 'concrete',
  oil: 'oil',
  crude_oil: 'oil',
  fuel: 'fuel',
  petrol: 'fuel',
  diesel: 'fuel',
  uranium: 'uranium',
  uranium_ore: 'uranium',
  electronics: 'electronics',
  chips: 'electronics',
  prefab_panels: 'prefab_panels',
  prefab: 'prefab_panels',
  panels: 'prefab_panels',
  vehicles: 'vehicles',
  vehicle: 'vehicles',
  trucks: 'vehicles',
  consumer_goods: 'consumer_goods',
  goods: 'consumer_goods',
  appliances: 'consumer_goods',
  electricity: 'electricity',
  power: 'electricity',
  bauxite: 'bauxite',
  bauxite_ore: 'bauxite',
  aluminum: 'aluminum',
  aluminium: 'aluminum',
  aluminum_ingot: 'aluminum',
  chemicals: 'chemicals',
  chemical: 'chemicals',
  plastics: 'chemicals',
});

const TIER_ALIASES = Object.freeze({
  uneducated: 'uneducated',
  laborer: 'uneducated',
  worker: 'uneducated',
  basic: 'basic',
  craftsman: 'basic',
  skilled: 'basic',
  university: 'university',
  scientist: 'university',
  engineer: 'university',
});

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeId(raw) {
  return String(raw ?? '').trim().toLowerCase();
}

/** Shared Railhead Dispatch drafting frame and baseline datum for 96x44 vehicle plates. */
function vehicleDraftingFrame(datumStroke = PALETTE.stoneMid) {
  return `
  <rect x="0.75" y="0.75" width="94.5" height="42.5" rx="5.5" fill="${PALETTE.castIron}" stroke="${PALETTE.stoneDark}" stroke-width="1"/>
  <rect x="2.5" y="2.5" width="91" height="39" rx="4" fill="${PALETTE.elevated}" fill-opacity="0.72"/>
  <path d="M5 9V5h4M91 9V5h-4M5 35v4h4M91 35v4h-4" fill="none" stroke="${PALETTE.brass}" stroke-width="0.9" opacity="0.55"/>
  <line x1="7" y1="36.5" x2="89" y2="36.5" stroke="${datumStroke}" stroke-width="1.2" stroke-linecap="round"/>`;
}

/**
 * Side-profile technical drafting SVG (`viewBox="0 0 96 44"`) for each of the 10
 * nation logistics vehicles (Stone-Age hand cart -> Modern electric freight).
 *
 * @param {string} vehicleId
 * @returns {string} inline SVG markup
 */
export function getNationVehicleSvg(vehicleId) {
  const key = normalizeId(vehicleId);
  let datum = PALETTE.stoneMid;
  let art = '';
  let resolved = key;

  switch (key) {
    case 'hand_cart':
      art = `
      <!-- Wooden bed & side stakes -->
      <polygon points="24,25 60,25 57,31 27,31" fill="${PALETTE.timber}" stroke="${PALETTE.cream}" stroke-width="0.7" stroke-opacity="0.75"/>
      <path d="M29 25v-6M38 25v-6M47 25v-6M55 25v-6M27 21h30" stroke="${PALETTE.timberLight}" stroke-width="1.3" stroke-linecap="round"/>
      <!-- Lashed timber & stone cargo -->
      <rect x="30" y="16" width="12" height="5" rx="1" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <rect x="43" y="17" width="10" height="4" rx="1" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <rect x="35" y="12.5" width="11" height="3.8" rx="1" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.5"/>
      <!-- Long pull shafts & cross handle -->
      <path d="M58 27L76 23M58 29L76 26" stroke="${PALETTE.ochre}" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="75" y1="21.5" x2="77" y2="27.5" stroke="${PALETTE.brass}" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Rear resting leg -->
      <path d="M28 31l-3 5.5" stroke="${PALETTE.timberLight}" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Large spoked wooden wheel -->
      <circle cx="43" cy="31" r="5.5" fill="${PALETTE.castIron}" stroke="${PALETTE.cream}" stroke-width="1.3"/>
      <path d="M43 25.5v11M37.5 31h11M39.1 27.1l7.8 7.8M46.9 27.1l-7.8 7.8" stroke="${PALETTE.brassDark}" stroke-width="0.8"/>
      <circle cx="43" cy="31" r="1.4" fill="${PALETTE.brass}"/>`;
      break;

    case 'ox_wagon':
      art = `
      <!-- Covered arched canvas canopy & timber wagon bed -->
      <path d="M16 22C17 11 26 9 35 9h8c8 0 13 3 14 13Z" fill="${PALETTE.cream}" fill-opacity="0.88" stroke="${PALETTE.muted}" stroke-width="0.9"/>
      <path d="M25 10v12M36 9v13M47 10v12" stroke="${PALETTE.stoneMid}" stroke-width="0.8" opacity="0.65"/>
      <rect x="14" y="22" width="44" height="8" rx="1" fill="${PALETTE.timber}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <line x1="14" y1="26" x2="58" y2="26" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <!-- Draft pole & yoke -->
      <path d="M58 26h14M70 21v8" stroke="${PALETTE.ochre}" stroke-width="1.4" stroke-linecap="round"/>
      <!-- Stylized draft ox silhouette -->
      <path d="M68 25c0-3 3-5 7-5h6c2.5 0 4 1.5 4.5 3.5l2 1.2-1.5 2-2.5-.3v9.6h-2v-5.5h-6.5v5.5h-2v-5.5h-3v5.5h-2Z" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <path d="M84 21.5c1.5-2.2 3-2.5 4-1.5" fill="none" stroke="${PALETTE.cream}" stroke-width="1.1" stroke-linecap="round"/>
      <!-- Spoked wagon wheels -->
      <g>
        <circle cx="23" cy="31" r="5.3" fill="${PALETTE.castIron}" stroke="${PALETTE.brass}" stroke-width="1.3"/>
        <path d="M23 25.8v10.4M17.8 31h10.4" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <circle cx="23" cy="31" r="1.2" fill="${PALETTE.cream}"/>
        <circle cx="49" cy="31.8" r="4.5" fill="${PALETTE.castIron}" stroke="${PALETTE.brass}" stroke-width="1.3"/>
        <path d="M49 27.3v9M44.5 31.8h9" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <circle cx="49" cy="31.8" r="1.1" fill="${PALETTE.cream}"/>
      </g>`;
      break;

    case 'river_barge':
      datum = PALETTE.slateBlue;
      art = `
      <!-- Water ripples -->
      <path d="M9 36.5c6 1.8 12-1.8 18 0s12-1.8 18 0 12-1.8 18 0 12-1.8 18 0" fill="none" stroke="${PALETTE.slateBlue}" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Shallow-draft barge hull -->
      <path d="M12 26h70l-6 9H18Z" fill="${PALETTE.timber}" stroke="${PALETTE.cream}" stroke-width="0.85"/>
      <path d="M14 29h66" stroke="${PALETTE.vermilion}" stroke-width="1.8"/>
      <!-- Stern cabin & tiller -->
      <rect x="17" y="18" width="14" height="8" rx="1" fill="${PALETTE.elevated}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <rect x="20" y="20" width="4" height="3" fill="${PALETTE.brassLight}"/>
      <rect x="25.5" y="20" width="3.5" height="3" fill="${PALETTE.brassLight}"/>
      <path d="M17 24l-5-2.5" stroke="${PALETTE.cream}" stroke-width="1.2" stroke-linecap="round"/>
      <!-- Cargo hold crates & timber mast -->
      <rect x="35" y="19" width="11" height="7" rx="0.8" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <rect x="47" y="17" width="12" height="9" rx="0.8" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <rect x="60" y="20" width="11" height="6" rx="0.8" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <path d="M52 17V9M52 11l14 4" stroke="${PALETTE.cream}" stroke-width="1.1" stroke-linecap="round"/>
      <circle cx="52" cy="9" r="1.2" fill="${PALETTE.vermilion}"/>`;
      break;

    case 'steam_traction':
      art = `
      <!-- Steam drafting wisps -->
      <circle cx="67" cy="9" r="2.6" fill="${PALETTE.cream}" opacity="0.5"/>
      <circle cx="61" cy="7.5" r="3.2" fill="${PALETTE.cream}" opacity="0.32"/>
      <!-- Canopy roof & operator cab -->
      <path d="M16 14h24" stroke="${PALETTE.brass}" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M19 14v13M37 14v13" stroke="${PALETTE.muted}" stroke-width="1.1"/>
      <rect x="17" y="21" width="19" height="10" rx="1" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.cream}" stroke-width="0.7"/>
      <!-- Riveted horizontal boiler & firebox -->
      <rect x="36" y="18" width="34" height="12" rx="2" fill="${PALETTE.castIron}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <rect x="42" y="21" width="6" height="5" rx="0.8" fill="${PALETTE.vermilion}"/>
      <rect x="44" y="22.5" width="2.5" height="2.5" fill="${PALETTE.brassLight}"/>
      <!-- Brass dome & tall smokestack -->
      <rect x="52" y="14" width="6" height="4.5" rx="2" fill="${PALETTE.brass}"/>
      <rect x="64" y="10" width="4.5" height="9" rx="0.6" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <!-- Brass flywheel -->
      <circle cx="48" cy="24" r="4.6" fill="none" stroke="${PALETTE.brass}" stroke-width="1.5"/>
      <circle cx="48" cy="24" r="1.2" fill="${PALETTE.cream}"/>
      <!-- Cleated heavy iron wheels -->
      <circle cx="28" cy="30" r="6.3" fill="${PALETTE.stoneDark}" stroke="${PALETTE.vermilion}" stroke-width="1.5"/>
      <circle cx="28" cy="30" r="2.2" fill="${PALETTE.brass}"/>
      <circle cx="66" cy="32" r="4.3" fill="${PALETTE.stoneDark}" stroke="${PALETTE.cream}" stroke-width="1.3"/>
      <circle cx="66" cy="32" r="1.4" fill="${PALETTE.brass}"/>`;
      break;

    case 'coal_lorry':
      art = `
      <!-- Heaped coal load -->
      <polygon points="15,19 22,12 34,11 46,13 54,19" fill="${PALETTE.deep}" stroke="${PALETTE.muted}" stroke-width="0.9"/>
      <path d="M23 15l8-2 9 2" fill="none" stroke="${PALETTE.cream}" stroke-width="0.8" opacity="0.6"/>
      <!-- Stake-side lorry bed -->
      <rect x="13" y="19" width="43" height="12" rx="1.2" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.85"/>
      <path d="M21 19v12M30 19v12M39 19v12M48 19v12" stroke="${PALETTE.deep}" stroke-width="1"/>
      <rect x="13" y="29" width="68" height="2.6" fill="${PALETTE.stoneDark}"/>
      <!-- Early industrial cab & radiator hood -->
      <rect x="57" y="15" width="13" height="14" rx="1.5" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="61" y="17.5" width="6.5" height="5" rx="0.8" fill="${PALETTE.castIron}"/>
      <path d="M70 21h10l2 3v5H70Z" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <circle cx="81.5" cy="24.5" r="1.3" fill="${PALETTE.brassLight}"/>
      <!-- Wheels -->
      <g fill="${PALETTE.castIron}" stroke="${PALETTE.cream}" stroke-width="1.3">
        <circle cx="24" cy="32.2" r="4.1"/><circle cx="46" cy="32.2" r="4.1"/><circle cx="74" cy="32.2" r="4.1"/>
      </g>
      <g fill="${PALETTE.brass}">
        <circle cx="24" cy="32.2" r="1.3"/><circle cx="46" cy="32.2" r="1.3"/><circle cx="74" cy="32.2" r="1.3"/>
      </g>`;
      break;

    case 'dump_truck':
      art = `
      <!-- Angled heavy steel tipper bed & quarry rock heap -->
      <polygon points="15,15 24,10 42,11 53,16" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <path d="M12 15h46l-4 14H17Z" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M22 15l-2 14M34 15l-1 14M46 15l-1 14" stroke="${PALETTE.brassDark}" stroke-width="1.2"/>
      <!-- Cab canopy guard -->
      <path d="M58 15h14v2.5H56Z" fill="${PALETTE.brass}"/>
      <!-- Hydraulic lift cylinder & heavy chassis -->
      <line x1="48" y1="29" x2="54" y2="21" stroke="${PALETTE.cream}" stroke-width="1.6"/>
      <rect x="16" y="29" width="66" height="3" rx="1" fill="${PALETTE.stoneDark}"/>
      <!-- Rugged cab -->
      <path d="M59 18h14l7 5v6H59Z" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <path d="M64 20h7.5l4.5 3.5H64Z" fill="${PALETTE.castIron}"/>
      <circle cx="79" cy="26.5" r="1.3" fill="${PALETTE.brassLight}"/>
      <!-- Deep-tread quarry tires -->
      <g fill="${PALETTE.deep}" stroke="${PALETTE.muted}" stroke-width="1.6">
        <circle cx="27" cy="31.8" r="4.5"/><circle cx="41" cy="31.8" r="4.5"/><circle cx="71" cy="31.8" r="4.5"/>
      </g>
      <g fill="${PALETTE.brass}">
        <circle cx="27" cy="31.8" r="1.6"/><circle cx="41" cy="31.8" r="1.6"/><circle cx="71" cy="31.8" r="1.6"/>
      </g>`;
      break;

    case 'concrete_mixer':
      art = `
      <!-- Discharge chute (rear) -->
      <path d="M17 17l-6 5h5" fill="none" stroke="${PALETTE.muted}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Tilted rotating mixing drum with Railhead stripes -->
      <path d="M18 17L30 11L53 14L56 24L45 29L20 26Z" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M27 12.5L32 27.5M39 12.2L44 28.5" stroke="${PALETTE.vermilion}" stroke-width="3.2"/>
      <rect x="20" y="28.5" width="62" height="3" rx="1" fill="${PALETTE.stoneDark}"/>
      <!-- Drum pedestal & water tank -->
      <path d="M24 26v3M51 24v5" stroke="${PALETTE.brass}" stroke-width="2"/>
      <!-- Forward cab -->
      <path d="M60 16h14l6 5v7.5H60Z" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <path d="M65 18.5h7l4 3.5H65Z" fill="${PALETTE.castIron}"/>
      <circle cx="79" cy="26" r="1.2" fill="${PALETTE.brassLight}"/>
      <!-- Triple axles -->
      <g fill="${PALETTE.deep}" stroke="${PALETTE.cream}" stroke-width="1.3">
        <circle cx="27" cy="32.2" r="4.1"/><circle cx="40" cy="32.2" r="4.1"/><circle cx="72" cy="32.2" r="4.1"/>
      </g>
      <g fill="${PALETTE.vermilion}">
        <circle cx="27" cy="32.2" r="1.4"/><circle cx="40" cy="32.2" r="1.4"/><circle cx="72" cy="32.2" r="1.4"/>
      </g>`;
      break;

    case 'heavy_crane':
      art = `
      <!-- Angled lattice crane boom & hanging hook -->
      <path d="M26 21L75 7L77 10L30 24Z" fill="none" stroke="${PALETTE.brass}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M36 18l4 3M46 15l4 3M56 12l4 3M66 9l4 3" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <line x1="76" y1="9" x2="76" y2="20" stroke="${PALETTE.cream}" stroke-width="0.9" stroke-dasharray="1.5 1"/>
      <path d="M74 20h4v2.5c0 1.4-2 2.2-2 2.2" fill="none" stroke="${PALETTE.brassLight}" stroke-width="1.2" stroke-linecap="round"/>
      <!-- Rotating counterweight turret -->
      <rect x="16" y="18" width="22" height="10" rx="1.5" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="18" y="20" width="7" height="4" fill="${PALETTE.castIron}"/>
      <rect x="13" y="21" width="4" height="6" fill="${PALETTE.brass}"/>
      <!-- Carrier deck & outriggers -->
      <rect x="14" y="28" width="66" height="3.2" rx="1" fill="${PALETTE.stoneMid}"/>
      <path d="M18 31v5M58 31v5" stroke="${PALETTE.brass}" stroke-width="1.6"/>
      <!-- Low-profile carrier cab -->
      <path d="M62 22h14l4 3.5v2.5H62Z" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="69" y="23.5" width="7" height="2.8" fill="${PALETTE.castIron}"/>
      <!-- Four carrier wheels -->
      <g fill="${PALETTE.deep}" stroke="${PALETTE.muted}" stroke-width="1.3">
        <circle cx="25" cy="32.5" r="3.8"/><circle cx="36" cy="32.5" r="3.8"/><circle cx="49" cy="32.5" r="3.8"/><circle cx="71" cy="32.5" r="3.8"/>
      </g>
      <g fill="${PALETTE.brass}">
        <circle cx="25" cy="32.5" r="1.2"/><circle cx="36" cy="32.5" r="1.2"/><circle cx="49" cy="32.5" r="1.2"/><circle cx="71" cy="32.5" r="1.2"/>
      </g>`;
      break;

    case 'panel_transporter':
      art = `
      <!-- Precast concrete wall panel carried on A-frame rack -->
      <rect x="15" y="10" width="42" height="18" rx="1" fill="${PALETTE.cream}" fill-opacity="0.92" stroke="${PALETTE.stoneMid}" stroke-width="1"/>
      <g fill="${PALETTE.castIron}">
        <rect x="20" y="14" width="7" height="6" rx="0.6"/>
        <rect x="32" y="14" width="7" height="6" rx="0.6"/>
        <rect x="44" y="14" width="7" height="6" rx="0.6"/>
      </g>
      <!-- Brass A-frame tie-down straps -->
      <path d="M18 28L25 10M54 28L47 10" stroke="${PALETTE.brass}" stroke-width="1.4"/>
      <line x1="15" y1="22.5" x2="57" y2="22.5" stroke="${PALETTE.vermilion}" stroke-width="1.2"/>
      <!-- Articulated low-loader trailer bed -->
      <rect x="11" y="28" width="52" height="3" rx="0.8" fill="${PALETTE.stoneDark}" stroke="${PALETTE.muted}" stroke-width="0.7"/>
      <!-- Cab-over tractor unit -->
      <path d="M64 15h14c2 0 4 2 4 4.5V30H64Z" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="71" y="17.5" width="9" height="5.5" rx="0.8" fill="${PALETTE.castIron}"/>
      <rect x="64" y="25" width="18" height="2" fill="${PALETTE.brass}"/>
      <circle cx="81" cy="28" r="1.1" fill="${PALETTE.brassLight}"/>
      <!-- Multi-axle trailer & tractor wheels -->
      <g fill="${PALETTE.deep}" stroke="${PALETTE.cream}" stroke-width="1.2">
        <circle cx="19" cy="32.5" r="3.8"/><circle cx="29" cy="32.5" r="3.8"/><circle cx="56" cy="32.5" r="3.8"/><circle cx="75" cy="32.5" r="3.8"/>
      </g>
      <g fill="${PALETTE.brass}">
        <circle cx="19" cy="32.5" r="1.2"/><circle cx="29" cy="32.5" r="1.2"/><circle cx="56" cy="32.5" r="1.2"/><circle cx="75" cy="32.5" r="1.2"/>
      </g>`;
      break;

    case 'electric_freight':
      datum = PALETTE.signalGreen;
      art = `
      <!-- Aerodynamic modern freight container -->
      <rect x="12" y="12" width="49" height="18" rx="2.2" fill="${PALETTE.cream}" stroke="${PALETTE.muted}" stroke-width="0.85"/>
      <rect x="12" y="22.5" width="49" height="3.2" fill="${PALETTE.signalGreen}"/>
      <rect x="12" y="25.7" width="49" height="1.2" fill="${PALETTE.brass}"/>
      <!-- Charge-bolt emblem on cargo box -->
      <polygon points="36,14.5 32.5,19 35.5,19 34,22 39,17.3 36,17.3" fill="${PALETTE.signalGreen}"/>
      <!-- Sleek sloped electric tractor cab -->
      <path d="M63 13h11c5 0 9 4.5 10.5 11v6H63Z" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <path d="M71 15.5h5.5c3 0 5.5 2.5 6.5 5.5H71Z" fill="${PALETTE.slateBlue}"/>
      <path d="M63 24h21.5" stroke="${PALETTE.signalGreen}" stroke-width="1.8"/>
      <circle cx="83" cy="27" r="1.4" fill="${PALETTE.brassLight}"/>
      <!-- Flush aero disc wheels -->
      <g fill="${PALETTE.castIron}" stroke="${PALETTE.signalGreen}" stroke-width="1.3">
        <circle cx="23" cy="32.2" r="4.1"/><circle cx="34" cy="32.2" r="4.1"/><circle cx="54" cy="32.2" r="4.1"/><circle cx="76" cy="32.2" r="4.1"/>
      </g>
      <g fill="${PALETTE.cream}">
        <circle cx="23" cy="32.2" r="1.4"/><circle cx="34" cy="32.2" r="1.4"/><circle cx="54" cy="32.2" r="1.4"/><circle cx="76" cy="32.2" r="1.4"/>
      </g>`;
      break;

    default:
      resolved = 'fallback';
      art = `
      <!-- Generic Railhead Dispatch utility flatbed fallback -->
      <rect x="18" y="20" width="42" height="10" rx="1.5" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <path d="M62 18h12l5 5v7H62Z" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="66" y="20" width="7" height="4" fill="${PALETTE.castIron}"/>
      <g fill="${PALETTE.castIron}" stroke="${PALETTE.muted}" stroke-width="1.3">
        <circle cx="28" cy="32.2" r="4"/><circle cx="70" cy="32.2" r="4"/>
      </g>`;
      break;
  }

  return `<svg class="nsa-vehicle-svg" data-vehicle="${esc(resolved)}" viewBox="0 0 96 44" width="96" height="44" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${vehicleDraftingFrame(datum)}${art}</svg>`;
}

/**
 * Crisp `viewBox="0 0 20 20"` SVG icon badge for every resource in `NATION_RESOURCE_ICON_IDS`,
 * with safe alias resolution (`wood`, `grain`, `crops`, `iron`, etc.) and clean fallback.
 *
 * @param {string} resourceId
 * @returns {string} inline SVG markup
 */
export function getResourceCargoSvg(resourceId) {
  const key = normalizeId(resourceId);
  const norm = RESOURCE_ALIASES[key] || null;
  let border = PALETTE.muted;
  let glyph = '';

  switch (norm) {
    case 'timber':
      border = PALETTE.timberLight;
      glyph = `
      <rect x="3.5" y="10.5" width="11" height="4" rx="2" fill="${PALETTE.timber}" stroke="${PALETTE.cream}" stroke-width="0.7"/>
      <rect x="5" y="5.8" width="11" height="4" rx="2" fill="${PALETTE.timberLight}" stroke="${PALETTE.cream}" stroke-width="0.7"/>
      <circle cx="14" cy="7.8" r="1.4" fill="${PALETTE.ochre}"/>
      <circle cx="12.5" cy="12.5" r="1.4" fill="${PALETTE.ochre}"/>`;
      break;

    case 'stone':
      border = PALETTE.stoneLight;
      glyph = `
      <rect x="3.5" y="10.5" width="6.2" height="4.8" rx="0.7" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="10.3" y="10.5" width="6.2" height="4.8" rx="0.7" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="6.9" y="5.2" width="6.2" height="4.8" rx="0.7" fill="${PALETTE.cream}" fill-opacity="0.88" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'clay':
      border = PALETTE.terracotta;
      glyph = `
      <path d="M3.5 13Q7 11.2 10 13T16.5 13V15.5H3.5Z" fill="${PALETTE.vermilionDark}"/>
      <path d="M3.5 9.8Q7 8 10 9.8T16.5 9.8V12.2H3.5Z" fill="${PALETTE.terracotta}"/>
      <path d="M3.5 6.6Q7 4.8 10 6.6T16.5 6.6V9H3.5Z" fill="${PALETTE.ochre}"/>`;
      break;

    case 'food':
      border = PALETTE.signalGreen;
      glyph = `
      <path d="M10 15.8V5" stroke="${PALETTE.brass}" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M10 11.5l-3.2-2.2M10 9l-2.8-2M10 11.5l3.2-2.2M10 9l2.8-2" stroke="${PALETTE.brassLight}" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M10 14.2c-2.6 0-4.4-1-5-2.6 2-.2 3.8.5 5 2.6Z" fill="${PALETTE.signalGreen}"/>
      <path d="M10 14.2c2.6 0 4.4-1 5-2.6-2-.2-3.8.5-5 2.6Z" fill="${PALETTE.signalGreen}"/>`;
      break;

    case 'copper_ore':
      border = PALETTE.brass;
      glyph = `
      <polygon points="4.2,13.8 6.5,6.5 13,5.8 16,10.2 13.8,15.2 7,15.2" fill="${PALETTE.brassDark}" stroke="${PALETTE.brassLight}" stroke-width="0.9"/>
      <path d="M7.2 9.8l3-1.6 2.4 2.8-2 2" fill="none" stroke="${PALETTE.signalGreen}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;

    case 'bronze':
      border = PALETTE.brass;
      glyph = `
      <polygon points="3.5,14.8 5,10.8 11,10.8 12.5,14.8" fill="${PALETTE.brassDark}" stroke="${PALETTE.cream}" stroke-width="0.6"/>
      <polygon points="7.5,14.8 9,10.8 15,10.8 16.5,14.8" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.6"/>
      <polygon points="5.5,10.4 7,6.4 13,6.4 14.5,10.4" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>`;
      break;

    case 'coal':
      border = PALETTE.muted;
      glyph = `
      <polygon points="4,14 6.2,7.2 11.2,5.2 16,8.4 14.8,14.4 8.5,15.6" fill="${PALETTE.stoneDark}" stroke="${PALETTE.cream}" stroke-width="1" stroke-linejoin="round"/>
      <path d="M11.2 5.2L9.8 10.8L14.8 14.4M6.2 7.2l3.6 3.6-5.8 3.2" fill="none" stroke="${PALETTE.muted}" stroke-width="0.8"/>`;
      break;

    case 'iron_ore':
      border = PALETTE.vermilion;
      glyph = `
      <polygon points="4,13.8 6.8,6.5 12.8,5.4 16.2,9.6 14.2,15 7.4,15.2" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <path d="M7 10.5l3.5-2.5 2.8 2" fill="none" stroke="${PALETTE.cream}" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M7.8 13l4.2-1.2" stroke="${PALETTE.brass}" stroke-width="1.2" stroke-linecap="round"/>`;
      break;

    case 'pig_iron':
      border = PALETTE.stoneLight;
      glyph = `
      <!-- Stacked cast/pig iron ingots -->
      <polygon points="3.5,14.8 4.8,10.8 11.2,10.8 12.5,14.8" fill="${PALETTE.stoneDark}" stroke="${PALETTE.stoneLight}" stroke-width="0.75" stroke-linejoin="round"/>
      <polygon points="7.5,14.8 8.8,10.8 15.2,10.8 16.5,14.8" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.75" stroke-linejoin="round"/>
      <polygon points="5.5,10.3 6.8,6.3 13.2,6.3 14.5,10.3" fill="${PALETTE.stoneLight}" stroke="${PALETTE.cream}" stroke-width="0.75" stroke-linejoin="round"/>
      <line x1="7.8" y1="8.3" x2="12.2" y2="8.3" stroke="${PALETTE.castIron}" stroke-width="0.85" stroke-linecap="round"/>`;
      break;

    case 'steel':
      border = PALETTE.cream;
      glyph = `
      <path d="M5 5.2h10v2.4h-3.6v4.8H15v2.4H5v-2.4h3.6V7.6H5Z" fill="${PALETTE.cream}" stroke="${PALETTE.slateBlue}" stroke-width="0.8" stroke-linejoin="round"/>
      <line x1="10" y1="7.6" x2="10" y2="12.4" stroke="${PALETTE.stoneMid}" stroke-width="0.9"/>`;
      break;

    case 'bricks':
      border = PALETTE.vermilion;
      glyph = `
      <g fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.7">
        <rect x="3.8" y="5.5" width="5.8" height="3.8" rx="0.5"/>
        <rect x="10.4" y="5.5" width="5.8" height="3.8" rx="0.5"/>
        <rect x="6.5" y="10.4" width="7" height="4" rx="0.5"/>
      </g>
      <rect x="3.8" y="10.4" width="2" height="4" rx="0.4" fill="${PALETTE.vermilionDark}"/>
      <rect x="14.2" y="10.4" width="2" height="4" rx="0.4" fill="${PALETTE.vermilionDark}"/>`;
      break;

    case 'concrete':
      border = PALETTE.muted;
      glyph = `
      <polygon points="4.5,7 10,4.5 15.5,7 15.5,13.5 10,16 4.5,13.5" fill="${PALETTE.stoneLight}" stroke="${PALETTE.cream}" stroke-width="0.8" stroke-linejoin="round"/>
      <path d="M4.5 7L10 9.5L15.5 7M10 9.5V16" fill="none" stroke="${PALETTE.deep}" stroke-width="0.85"/>
      <circle cx="7.2" cy="11.8" r="0.7" fill="${PALETTE.cream}"/>
      <circle cx="12.8" cy="12.2" r="0.7" fill="${PALETTE.castIron}"/>`;
      break;

    case 'oil':
      border = PALETTE.brass;
      glyph = `
      <path d="M10 4C7.2 7.8 5.8 9.8 5.8 11.8a4.2 4.2 0 0 0 8.4 0c0-2-1.4-4-4.2-7.8Z" fill="${PALETTE.deep}" stroke="${PALETTE.brass}" stroke-width="1.2"/>
      <path d="M8.2 12a1.9 1.9 0 0 0 1.8 1.8" fill="none" stroke="${PALETTE.cream}" stroke-width="1" stroke-linecap="round"/>`;
      break;

    case 'fuel':
      border = PALETTE.vermilion;
      glyph = `
      <rect x="5.2" y="6.2" width="9.6" height="9.4" rx="1.4" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="7" y="4.2" width="4.5" height="2" rx="0.5" fill="${PALETTE.brass}"/>
      <path d="M7.2 8.4l5.6 5.2M12.8 8.4l-5.6 5.2" stroke="${PALETTE.brassLight}" stroke-width="1.1" stroke-linecap="round"/>`;
      break;

    case 'uranium':
      border = PALETTE.mineralOlive;
      glyph = `
      <circle cx="10" cy="10" r="1.7" fill="${PALETTE.brass}"/>
      <path d="M10 8.2L7.7 4.6a5.4 5.4 0 0 1 4.6 0Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.55"/>
      <path d="M8.5 10.8L4.6 10.8a5.4 5.4 0 0 0 2.3 3.9Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.55"/>
      <path d="M11.5 10.8L15.4 10.8a5.4 5.4 0 0 1-2.3 3.9Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.55"/>`;
      break;

    case 'electronics':
      border = PALETTE.signalGreen;
      glyph = `
      <rect x="6" y="6" width="8" height="8" rx="1.2" fill="${PALETTE.elevated}" stroke="${PALETTE.signalGreen}" stroke-width="1.1"/>
      <rect x="8.2" y="8.2" width="3.6" height="3.6" rx="0.5" fill="${PALETTE.brass}"/>
      <path d="M8 4v2M12 4v2M8 14v2M12 14v2M4 8h2M4 12h2M14 8h2M14 12h2" stroke="${PALETTE.cream}" stroke-width="1" stroke-linecap="round"/>`;
      break;

    case 'prefab_panels':
      border = PALETTE.cream;
      glyph = `
      <rect x="4.2" y="5.5" width="11.6" height="9.8" rx="0.8" fill="${PALETTE.cream}" fill-opacity="0.9" stroke="${PALETTE.stoneMid}" stroke-width="0.8"/>
      <rect x="6" y="7.5" width="3.2" height="4.2" rx="0.4" fill="${PALETTE.castIron}"/>
      <rect x="10.8" y="7.5" width="3.2" height="4.2" rx="0.4" fill="${PALETTE.castIron}"/>
      <path d="M7 5.5V4M13 5.5V4" stroke="${PALETTE.brass}" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="4.2" y1="13.2" x2="15.8" y2="13.2" stroke="${PALETTE.vermilion}" stroke-width="1"/>`;
      break;

    case 'vehicles':
      border = PALETTE.vermilion;
      glyph = `
      <rect x="3.5" y="7.2" width="7.8" height="5.6" rx="0.8" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.7"/>
      <path d="M11.3 8.4h3.2l2 2.2V12.8h-5.2Z" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.7" stroke-linejoin="round"/>
      <rect x="12.3" y="9.3" width="2.2" height="1.5" rx="0.3" fill="${PALETTE.castIron}"/>
      <line x1="3.5" y1="13.1" x2="16.5" y2="13.1" stroke="${PALETTE.stoneLight}" stroke-width="1"/>
      <circle cx="6.2" cy="14.4" r="1.6" fill="${PALETTE.castIron}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <circle cx="14" cy="14.4" r="1.6" fill="${PALETTE.castIron}" stroke="${PALETTE.cream}" stroke-width="0.9"/>`;
      break;

    case 'consumer_goods':
      border = PALETTE.brass;
      glyph = `
      <rect x="4.2" y="5.6" width="11.6" height="9.8" rx="1.2" fill="${PALETTE.elevated}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <line x1="4.2" y1="9" x2="15.8" y2="9" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <line x1="10" y1="5.6" x2="10" y2="15.4" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <rect x="5.9" y="10.8" width="2.5" height="2.5" rx="0.4" fill="${PALETTE.signalGreen}"/>
      <path d="M11.8 11.4h2.4M11.8 13h2.4" stroke="${PALETTE.cream}" stroke-width="0.9" stroke-linecap="round"/>
      <path d="M8.2 5.6l1.8-1.6 1.8 1.6" fill="none" stroke="${PALETTE.vermilion}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;

    case 'electricity':
      border = PALETTE.brass;
      glyph = `
      <polygon points="11.4,3.8 5.6,10.8 9.6,10.8 8.4,16.2 14.4,9.2 10.4,9.2" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.75" stroke-linejoin="round"/>`;
      break;

    case 'bauxite':
      border = PALETTE.terracotta;
      glyph = `
      <!-- Reddish-ochre bauxite ore chunks -->
      <polygon points="3.8,14.5 6,8 11.4,6.4 13.8,11.6 10.2,15.6 5.4,15.6" fill="#b86443" stroke="${PALETTE.cream}" stroke-width="0.75" stroke-linejoin="round"/>
      <polygon points="10.2,15 12.2,9.2 16.4,10.4 15.8,15.2" fill="${PALETTE.terracotta}" stroke="${PALETTE.ochre}" stroke-width="0.75" stroke-linejoin="round"/>
      <circle cx="8" cy="11" r="1.1" fill="${PALETTE.ochre}"/>
      <circle cx="13.4" cy="12.6" r="0.9" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'aluminum':
      border = '#cfd6dc';
      glyph = `
      <!-- Bright brushed silver-grey aluminum ingot bars -->
      <polygon points="3.5,14.8 4.9,10.8 11.1,10.8 12.5,14.8" fill="#9aa5b1" stroke="${PALETTE.deep}" stroke-width="0.7" stroke-linejoin="round"/>
      <polygon points="7.5,14.8 8.9,10.8 15.1,10.8 16.5,14.8" fill="#cfd6dc" stroke="${PALETTE.deep}" stroke-width="0.7" stroke-linejoin="round"/>
      <polygon points="5.5,10.3 6.9,6.3 13.1,6.3 14.5,10.3" fill="#eef2f5" stroke="${PALETTE.deep}" stroke-width="0.7" stroke-linejoin="round"/>
      <line x1="7.4" y1="8.1" x2="12.4" y2="8.1" stroke="#ffffff" stroke-width="0.9" stroke-linecap="round"/>
      <line x1="9.6" y1="12.6" x2="14.2" y2="12.6" stroke="#ffffff" stroke-width="0.8" stroke-linecap="round"/>`;
      break;


    case 'chemicals':
      border = PALETTE.signalGreen;
      glyph = `
      <!-- Amber reagent drum (left) & emerald Erlenmeyer flask (right) -->
      <rect x="3.5" y="7.2" width="5.4" height="8" rx="1" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.75"/>
      <line x1="3.5" y1="9.8" x2="8.9" y2="9.8" stroke="${PALETTE.brassDark}" stroke-width="0.9"/>
      <line x1="3.5" y1="12.6" x2="8.9" y2="12.6" stroke="${PALETTE.brassDark}" stroke-width="0.9"/>
      <path d="M11.6 4.8h2.6v2.7l2.5 5.8a1.4 1.4 0 0 1-1.3 2h-5a1.4 1.4 0 0 1-1.3-2l2.5-5.8Z" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="0.85" stroke-linejoin="round"/>
      <path d="M10.4 11.4h5l1 2.2a1 1 0 0 1-.9 1.4h-5.2a1 1 0 0 1-.9-1.4Z" fill="${PALETTE.signalGreen}"/>
      <line x1="10.9" y1="4.8" x2="14.9" y2="4.8" stroke="${PALETTE.brassLight}" stroke-width="1.1" stroke-linecap="round"/>
      <circle cx="12.6" cy="13.2" r="0.75" fill="${PALETTE.brassLight}"/>`;
      break;

    default:
      glyph = `
      <rect x="4.5" y="5.2" width="11" height="9.6" rx="1.2" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <path d="M4.5 10h11M10 5.2v9.6" stroke="${PALETTE.muted}" stroke-width="0.9"/>`;
      break;
  }

  return `<svg class="nsa-resource-svg" data-resource="${esc(norm || key || 'unknown')}" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect x="0.8" y="0.8" width="18.4" height="18.4" rx="4" fill="${PALETTE.castIron}" stroke="${border}" stroke-width="1.1"/>${glyph}</svg>`;
}

/**
 * Crisp `viewBox="0 0 20 20"` SVG badge for citizen education tiers:
 *  - `'uneducated'` (hard-hat / pickaxe laborer)
 *  - `'basic'` (gears / craftsman)
 *  - `'university'` (mortarboard / drafting compass scientist)
 *
 * @param {string} tier
 * @returns {string} inline SVG markup
 */
export function getCitizenTierIconSvg(tier) {
  const key = normalizeId(tier);
  const norm = TIER_ALIASES[key] || null;
  let border = PALETTE.muted;
  let glyph = '';

  switch (norm) {
    case 'uneducated':
      border = PALETTE.vermilion;
      glyph = `
      <!-- Laborer hard-hat dome & brim -->
      <path d="M4.8 10.6a5.2 5.2 0 0 1 10.4 0Z" fill="${PALETTE.brass}" stroke="${PALETTE.cream}" stroke-width="0.7"/>
      <rect x="3.8" y="10.4" width="12.4" height="1.8" rx="0.8" fill="${PALETTE.vermilion}"/>
      <line x1="10" y1="5.4" x2="10" y2="10.4" stroke="${PALETTE.brassLight}" stroke-width="1"/>
      <!-- Crossed pickaxe silhouette below -->
      <path d="M6.5 16.2L12.5 12.2" stroke="${PALETTE.cream}" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M10.8 11.4c1.4.2 2.6.9 3.4 2" fill="none" stroke="${PALETTE.muted}" stroke-width="1.2" stroke-linecap="round"/>`;
      break;

    case 'basic':
      border = PALETTE.brass;
      glyph = `
      <!-- Craftsman precision gear -->
      <path d="M10 4.2v1.6M10 14.2v1.6M4.2 10h1.6M14.2 10h1.6M5.9 5.9l1.1 1.1M13 13l1.1 1.1M14.1 5.9L13 7M7 13l-1.1 1.1" stroke="${PALETTE.brass}" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="10" cy="10" r="3.6" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="1.2"/>
      <circle cx="10" cy="10" r="1.4" fill="${PALETTE.brass}"/>`;
      break;

    case 'university':
      border = PALETTE.signalGreen;
      glyph = `
      <!-- Academic mortarboard & tassel -->
      <polygon points="10,4.2 16.2,7.2 10,10.2 3.8,7.2" fill="${PALETTE.cream}" stroke="${PALETTE.signalGreen}" stroke-width="0.75" stroke-linejoin="round"/>
      <path d="M6.6 8.8v2.6c0 1 1.5 1.7 3.4 1.7s3.4-.7 3.4-1.7V8.8" fill="${PALETTE.elevated}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <path d="M15.4 7.7v3.4" stroke="${PALETTE.brass}" stroke-width="1" stroke-linecap="round"/>
      <!-- Drafting compass legs -->
      <path d="M10 12.4L7.4 16.2M10 12.4L12.6 16.2" stroke="${PALETTE.signalGreen}" stroke-width="1.1" stroke-linecap="round"/>`;
      break;

    default:
      glyph = `
      <circle cx="10" cy="7.5" r="2.4" fill="${PALETTE.muted}"/>
      <path d="M5.5 15.2c0-2.4 2-3.8 4.5-3.8s4.5 1.4 4.5 3.8Z" fill="${PALETTE.stoneLight}"/>`;
      break;
  }

  return `<svg class="nsa-tier-svg" data-tier="${esc(norm || key || 'unknown')}" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect x="0.8" y="0.8" width="18.4" height="18.4" rx="4" fill="${PALETTE.castIron}" stroke="${border}" stroke-width="1.1"/>${glyph}</svg>`;
}
