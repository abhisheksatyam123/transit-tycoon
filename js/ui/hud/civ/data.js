/** Data tables of the civ HUD. No DOM. */

import { CIV_ERAS, CIV_RESOURCES, CIV_TECHS } from '../../../config/civ/civRtsEras.js';
import { CIV_BUILDINGS, CIV_UNIT_TYPES } from '../../../config/civ/civUnits.js';

export const PLAYER_FACTION_ID = 1;

export const FACTION_BADGE_META = Object.freeze({
  1: { name: 'Blue', badge: '🔵', color: '#2563eb' },
  2: { name: 'Red', badge: '🔴', color: '#dc2626' },
  3: { name: 'Green', badge: '🟢', color: '#16a34a' },
  4: { name: 'Amber', badge: '🟡', color: '#d97706' },
});

export const SKIRMISH_PRESETS = Object.freeze([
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

export const WAR_UNIT_CLASSES = Object.freeze([
  { id: 'infantry', label: 'Infantry' },
  { id: 'ranged', label: 'Ranged' },
  { id: 'firearms', label: 'Firearms' },
  { id: 'mounted', label: 'Mounted' },
  { id: 'siege', label: 'Siege' },
  { id: 'air', label: 'Air' },
  { id: 'naval', label: 'Naval' },
]);

export const BUILDING_BY_ID = Object.fromEntries(CIV_BUILDINGS.map((b) => [b.id, b]));
export const UNIT_BY_ID = Object.fromEntries(CIV_UNIT_TYPES.map((u) => [u.id, u]));
export const TECH_BY_ID = Object.fromEntries(CIV_TECHS.map((t) => [t.id, t]));
export const ERA_BY_ID = Object.fromEntries(CIV_ERAS.map((e) => [e.id, e]));
export const RES_ICON_BY_ID = Object.fromEntries(CIV_RESOURCES.map((r) => [r.id, r.icon]));

/** Extra Naval, Air, and Singularity building/unit fallbacks for forward-compatibility. */
export const EXTRA_TRAIN_UNITS_BY_BUILDING = Object.freeze({
  shipyard: ['galley', 'frigate', 'battleship'],
  military_airfield: ['fighter_jet', 'stealth_bomber'],
});

export const EXTRA_BUILDING_IDS = new Set(['shipyard', 'military_airfield', 'singularity_core_site']);
export const EXTRA_UNIT_IDS = new Set(['galley', 'frigate', 'battleship', 'fighter_jet', 'stealth_bomber']);

export const FIREARMS_UNIT_IDS = new Set([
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

export const MOUNTED_UNIT_IDS = new Set([
  'war_chariot',
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
]);

/** Precomputed map: techId -> array of unlocked unit/building defs. */
export const UNITS_BY_TECH_REQ = new Map();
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

export const BUILDINGS_BY_TECH_REQ = new Map();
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

export const FORMATION_OPTIONS = Object.freeze([
  { id: 'line', label: 'Line' },
  { id: 'wedge', label: 'Wedge' },
  { id: 'box', label: 'Box' },
  { id: 'scattered', label: 'Scattered' },
]);

export const STANCE_OPTIONS = Object.freeze([
  { id: 'aggressive', label: 'Aggressive' },
  { id: 'defensive', label: 'Defensive' },
  { id: 'stand_ground', label: 'Stand Ground' },
]);

export const PHASE_ICON = Object.freeze({
  dawn: '🌅',
  day: '☀️',
  dusk: '🌇',
  night: '🌙',
});

export const PHASE_LABEL = Object.freeze({
  dawn: 'Dawn',
  day: 'Day',
  dusk: 'Dusk',
  night: 'Night',
});

export const RES_LABEL_BY_ID = Object.freeze(
  Object.fromEntries(CIV_RESOURCES.map((r) => [r.id, r.name]))
);

export const BUILDING_ICON_ALIASES = Object.freeze({ chariot_stable: 'chariot_yard', watchtower: 'watch_tower' });

/** Campaign build-menu categories (bottom-right panel tabs), in display order. */
export const CAMPAIGN_BUILD_TABS = Object.freeze([
  Object.freeze({ id: 'shelters', label: 'Shelters' }),
  Object.freeze({ id: 'workshops', label: 'Workshops' }),
  Object.freeze({ id: 'forage', label: 'Forage & Hunt' }),
  Object.freeze({ id: 'defense', label: 'Defense' }),
  Object.freeze({ id: 'ceremony', label: 'Ceremony' }),
]);

/** Build palette list: CIV_BUILDINGS plus a Gatehouse fallback when the config has none. */
export const HUD_BUILDINGS = BUILDING_BY_ID.gatehouse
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
export const HUD_BUILDING_BY_ID = Object.fromEntries(HUD_BUILDINGS.map((b) => [b.id, b]));
