/**
 * Pure Civ+RTS Unit Inventory & Equipment Gear Catalog.
 *
 * Zero DOM globals, zero simulation/renderer imports.
 * Defines equipment slots, era-progressive gear for Archer, Infantry, Firearms,
 * and Mounted archetypes, default era loadouts, slot compatibility filtering,
 * and stat bonus resolution.
 */

/** @type {ReadonlyArray<'weapon'|'headgear'|'armor'|'offhand'|'pack'>} */
export const UNIT_INVENTORY_SLOTS = Object.freeze([
  'weapon',
  'headgear',
  'armor',
  'offhand',
  'pack',
]);

const gear = (id, name, eraMin, roles, atkBonus = 0, defBonus = 0, rangeBonus = 0, speedBonus = 0) =>
  Object.freeze({
    id,
    name,
    eraMin,
    roles: Object.freeze(roles),
    atkBonus,
    defBonus,
    rangeBonus,
    speedBonus,
  });

/**
 * Equipment catalog keyed by inventory slot.
 * Each item specifies `{ id, name, eraMin, roles, atkBonus, defBonus, rangeBonus, speedBonus }`.
 */
export const UNIT_GEAR_CATALOG = Object.freeze({
  weapon: Object.freeze([
    // Archer weapons
    gear('shortbow', 'Shortbow', 0, ['archer', 'mounted'], 1, 0, 0, 0),
    gear('recurve_bow', 'Recurve Bow', 1, ['archer', 'mounted'], 3, 0, 0.5, 0),
    gear('longbow', 'English Longbow', 2, ['archer'], 5, 0, 1.2, 0),
    gear('crossbow', 'Heavy Crossbow', 3, ['archer'], 8, 0, 1.0, -0.005),
    gear('scoped_rifle', 'Scoped Marksman Rifle', 5, ['archer', 'firearms'], 14, 0, 2.2, 0),
    gear('plasma_bow', 'Plasma Railbow', 7, ['archer'], 24, 0, 3.0, 0.01),
    // Infantry weapons
    gear('spiked_club', 'Spiked Club', 0, ['infantry'], 1, 0, 0, 0),
    gear('bronze_spear', 'Bronze Spear', 1, ['infantry'], 3, 1, 0.2, 0),
    gear('steel_sword', 'Tempered Steel Sword', 2, ['infantry', 'mounted'], 6, 1, 0, 0.005),
    gear('bayonet_musket', 'Bayonet Musket', 4, ['infantry', 'firearms'], 10, 0, 1.5, 0),
    gear('assault_rifle', 'Tactical Assault Rifle', 6, ['infantry', 'firearms', 'mounted'], 17, 0, 2.0, 0.005),
    gear('pulse_rifle', 'Singularity Pulse Rifle', 7, ['infantry', 'firearms'], 26, 1, 2.8, 0.01),
    // Firearms & Mounted weapons (Wave 11A)
    gear('handgonne', 'Cast-Iron Handgonne', 3, ['firearms', 'infantry'], 8, 0, 0.8, -0.003),
    gear('flintlock_musket', 'Flintlock Musket', 4, ['firearms', 'infantry', 'mounted'], 11, 0, 1.4, 0),
    gear('bolt_rifle', 'Bolt-Action Rifle', 4, ['firearms', 'infantry'], 14, 0, 2.0, 0),
    gear('sniper_rifle', 'Precision Sniper Rifle', 5, ['firearms', 'archer'], 24, 0, 3.2, -0.003),
    gear('heavy_mg', 'Belt-Fed Heavy MG', 5, ['firearms'], 20, 1, 1.8, -0.008),
    gear('rail_sniper_rifle', 'Electromagnetic Rail Sniper', 6, ['firearms', 'archer'], 34, 0, 4.2, 0),
    gear('cavalry_lance', 'Couched Cavalry Lance', 3, ['mounted'], 12, 1, 0.4, 0.004),
    gear('cavalry_carbine', 'Repeating Cavalry Carbine', 4, ['mounted', 'firearms'], 15, 0, 1.8, 0.005),
    gear('plasma_carbine', 'Antigrav Plasma Carbine', 6, ['mounted', 'firearms'], 26, 1, 2.6, 0.01),
  ]),

  headgear: Object.freeze([
    // Archer headgear
    gear('hood', 'Scout Hood', 0, ['archer', 'mounted'], 0, 0, 0.2, 0.004),
    gear('feathered_cap', 'Feathered Cap', 2, ['archer', 'mounted'], 1, 1, 0.4, 0.005),
    gear('kettle_helm', 'Iron Kettle Helm', 3, ['archer', 'firearms'], 0, 3, 0, 0),
    gear('optic_visor', 'Ballistic Optic Visor', 6, ['archer', 'firearms', 'mounted'], 3, 4, 1.2, 0.005),
    // Infantry headgear
    gear('headband', 'Tribal Headband', 0, ['infantry'], 0, 0, 0, 0.003),
    gear('bronze_helm', 'Bronze Helm', 1, ['infantry', 'mounted'], 0, 2, 0, 0),
    gear('plumed_helm', 'Plumed Great Helm', 2, ['infantry', 'mounted'], 1, 4, 0, 0),
    gear('shako_hat', 'Regimental Shako', 4, ['infantry', 'firearms'], 1, 2, 0.2, 0.004),
    gear('tactical_helmet', 'Composite Tactical Helmet', 6, ['infantry', 'firearms', 'mounted'], 1, 6, 0.3, 0),
    gear('exo_visor', 'Exo-Frame Visor', 7, ['infantry', 'firearms', 'mounted'], 4, 9, 0.8, 0.006),
    // Firearms & Mounted headgear (Wave 11A)
    gear('ghillie_hood', 'Ghillie Recon Hood', 5, ['firearms', 'archer'], 2, 2, 1.4, 0.004),
    gear('tricorn_hat', 'Dragoon Tricorn Hat', 4, ['firearms', 'mounted', 'infantry'], 1, 2, 0.5, 0.005),
    gear('greathelm', 'Tempered Knight Greathelm', 3, ['mounted', 'infantry'], 1, 6, 0, -0.003),
  ]),

  armor: Object.freeze([
    gear('pelt', 'Animal Pelt', 0, ['all'], 0, 1, 0, 0.002),
    gear('leather_tunic', 'Reinforced Leather Tunic', 1, ['all'], 0, 2, 0, 0.003),
    gear('bronze_cuirass', 'Bronze Cuirass', 1, ['infantry', 'mounted'], 0, 4, 0, -0.003),
    gear('plate_mail', 'Steel Plate Mail', 3, ['infantry', 'mounted'], 0, 7, 0, -0.006),
    gear('uniform_coat', 'Line Infantry Coat', 4, ['all'], 1, 4, 0, 0.002),
    gear('tactical_vest', 'Kevlar Tactical Vest', 6, ['all'], 1, 8, 0, 0),
    gear('exo_plate', 'Nanocarbon Exo-Plate', 7, ['all'], 3, 13, 0, 0.008),
    // Firearms & Mounted armor (Wave 11A)
    gear('sniper_cloak', 'Camouflaged Sniper Cloak', 5, ['firearms', 'archer'], 2, 4, 1.0, 0.006),
    gear('horse_barding', 'Steel Horse Barding', 3, ['mounted'], 1, 9, 0, -0.004),
  ]),

  offhand: Object.freeze([
    gear('none', 'Empty Offhand', 0, ['all'], 0, 0, 0, 0.004),
    // Archer quivers & power cells
    gear('reed_quiver', 'Woven Reed Quiver', 0, ['archer', 'mounted'], 1, 0, 0.2, 0),
    gear('leather_quiver', 'Stitched Leather Quiver', 1, ['archer', 'mounted'], 2, 0, 0.5, 0.002),
    gear('steel_quiver', 'Steel Bolt Case', 3, ['archer'], 4, 1, 0.8, 0),
    gear('energy_cell_pack', 'Plasma Energy Cell Pack', 7, ['archer', 'firearms', 'mounted'], 8, 1, 1.5, 0.005),
    // Infantry & Mounted shields
    gear('wood_buckler', 'Wooden Buckler', 0, ['infantry'], 0, 2, 0, 0),
    gear('round_shield', 'Bronze Round Shield', 1, ['infantry', 'mounted'], 0, 4, 0, -0.002),
    gear('kite_shield', 'Heraldic Kite Shield', 2, ['infantry', 'mounted'], 1, 6, 0, -0.004),
    gear('riot_shield', 'Ballistic Riot Shield', 6, ['infantry', 'firearms'], 1, 9, 0, -0.005),
    gear('holo_shield', 'Hard-Light Holo Shield', 7, ['infantry', 'firearms', 'mounted'], 2, 13, 0, 0.003),
    // Firearms & Mounted offhand (Wave 11A)
    gear('ammo_belt', 'Linked Ammo Belt', 5, ['firearms', 'mounted'], 6, 1, 0.6, -0.002),
  ]),

  pack: Object.freeze([
    // Archer & Firearms packs & cloaks
    gear('ranger_cloak', 'Ranger Cloak', 0, ['archer', 'mounted'], 0, 1, 0.3, 0.005),
    gear('ammo_pack', 'Field Munitions Pack', 4, ['archer', 'firearms', 'mounted'], 3, 1, 0.6, 0),
    gear('stealth_cape', 'Active Stealth Cape', 7, ['archer', 'firearms'], 4, 4, 1.0, 0.01),
    // Infantry packs
    gear('bedroll', 'Campaign Bedroll', 0, ['infantry', 'mounted', 'firearms'], 0, 1, 0, 0.002),
    gear('banner_pole', 'War Banner Standard', 2, ['infantry', 'mounted'], 3, 2, 0, 0),
    gear('tactical_pack', 'Modular Tactical Pack', 6, ['infantry', 'firearms', 'mounted'], 2, 4, 0.3, 0.004),
    gear('jet_pack', 'Vectored Jump Pack', 7, ['infantry', 'firearms', 'mounted'], 3, 4, 0.5, 0.018),
    // Firearms stabilizer pack (Wave 11A)
    gear('bipod_pack', 'Stabilizer Bipod Pack', 5, ['firearms', 'archer'], 4, 2, 1.2, -0.002),
  ]),
});

/** Fast lookup map: slot -> (gearId -> gearDef). */
const GEAR_BY_SLOT_AND_ID = Object.freeze(
  Object.fromEntries(
    UNIT_INVENTORY_SLOTS.map((slot) => [
      slot,
      Object.freeze(Object.fromEntries(UNIT_GEAR_CATALOG[slot].map((item) => [item.id, item]))),
    ]),
  ),
);

const INFANTRY_TYPES = new Set([
  'clubman',
  'spearman',
  'swordsman',
  'infantry',
]);

const FIREARMS_TYPES = new Set([
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
  'rail_sniper',
]);

const MOUNTED_TYPES = new Set([
  'war_chariot',
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
  'armored_car',
]);

/**
 * Resolve a unit type ID into a gear role category (`'archer' | 'infantry' | 'firearms' | 'mounted' | 'all'`).
 * @param {string} unitType
 * @returns {'archer'|'infantry'|'firearms'|'mounted'|'all'}
 */
function resolveUnitGearRole(unitType) {
  const t = typeof unitType === 'string' ? unitType.toLowerCase() : '';
  if (t === 'archer') return 'archer';
  if (FIREARMS_TYPES.has(t)) return 'firearms';
  if (MOUNTED_TYPES.has(t)) return 'mounted';
  if (INFANTRY_TYPES.has(t)) return 'infantry';
  return 'all';
}

/**
 * Return the default 5-slot equipment loadout `{ weapon, headgear, armor, offhand, pack }`
 * appropriate for `unitType` and `eraIndex` (0..7).
 *
 * @param {string} unitType
 * @param {number} [eraIndex=0]
 * @returns {{ weapon: string, headgear: string, armor: string, offhand: string, pack: string }}
 */
export function getDefaultUnitInventory(unitType, eraIndex = 0) {
  const era = Number.isFinite(eraIndex) ? Math.max(0, Math.floor(eraIndex)) : 0;
  const t = typeof unitType === 'string' ? unitType.toLowerCase() : 'infantry';

  if (t === 'archer') {
    if (era >= 7) {
      return {
        weapon: 'plasma_bow',
        headgear: 'optic_visor',
        armor: 'exo_plate',
        offhand: 'energy_cell_pack',
        pack: 'stealth_cape',
      };
    }
    if (era >= 5) {
      return {
        weapon: 'scoped_rifle',
        headgear: 'optic_visor',
        armor: 'tactical_vest',
        offhand: 'steel_quiver',
        pack: 'ammo_pack',
      };
    }
    if (era >= 3) {
      return {
        weapon: 'crossbow',
        headgear: 'kettle_helm',
        armor: 'uniform_coat',
        offhand: 'steel_quiver',
        pack: 'ammo_pack',
      };
    }
    if (era >= 2) {
      return {
        weapon: 'longbow',
        headgear: 'feathered_cap',
        armor: 'leather_tunic',
        offhand: 'leather_quiver',
        pack: 'ranger_cloak',
      };
    }
    if (era >= 1) {
      return {
        weapon: 'recurve_bow',
        headgear: 'hood',
        armor: 'leather_tunic',
        offhand: 'leather_quiver',
        pack: 'ranger_cloak',
      };
    }
    return {
      weapon: 'shortbow',
      headgear: 'hood',
      armor: 'pelt',
      offhand: 'reed_quiver',
      pack: 'ranger_cloak',
    };
  }

  // Melee infantry defaults
  if (t === 'clubman') {
    return {
      weapon: 'spiked_club',
      headgear: 'headband',
      armor: 'pelt',
      offhand: 'wood_buckler',
      pack: 'bedroll',
    };
  }
  if (t === 'spearman') {
    return {
      weapon: 'bronze_spear',
      headgear: 'bronze_helm',
      armor: 'bronze_cuirass',
      offhand: 'round_shield',
      pack: 'bedroll',
    };
  }
  if (t === 'swordsman') {
    return {
      weapon: 'steel_sword',
      headgear: 'plumed_helm',
      armor: 'plate_mail',
      offhand: 'kite_shield',
      pack: 'banner_pole',
    };
  }

  // Unmounted firearms defaults (Wave 11A)
  if (t === 'hand_cannoneer') {
    return {
      weapon: 'handgonne',
      headgear: 'kettle_helm',
      armor: 'leather_tunic',
      offhand: 'none',
      pack: 'bedroll',
    };
  }
  if (t === 'musketeer' || t === 'musketman') {
    return {
      weapon: era >= 4 ? 'flintlock_musket' : 'bayonet_musket',
      headgear: 'shako_hat',
      armor: 'uniform_coat',
      offhand: 'none',
      pack: 'ammo_pack',
    };
  }
  if (t === 'rifleman') {
    return {
      weapon: 'bolt_rifle',
      headgear: 'shako_hat',
      armor: 'uniform_coat',
      offhand: 'none',
      pack: 'ammo_pack',
    };
  }
  if (t === 'sniper') {
    return {
      weapon: 'sniper_rifle',
      headgear: 'ghillie_hood',
      armor: 'sniper_cloak',
      offhand: 'none',
      pack: 'bipod_pack',
    };
  }
  if (t === 'machine_gunner') {
    return {
      weapon: 'heavy_mg',
      headgear: 'tactical_helmet',
      armor: 'tactical_vest',
      offhand: 'ammo_belt',
      pack: 'bipod_pack',
    };
  }
  if (t === 'rail_sniper') {
    return {
      weapon: 'rail_sniper_rifle',
      headgear: 'optic_visor',
      armor: 'sniper_cloak',
      offhand: 'energy_cell_pack',
      pack: 'bipod_pack',
    };
  }

  // Mounted unit defaults (Wave 11A)
  if (t === 'horse_archer') {
    return {
      weapon: 'recurve_bow',
      headgear: 'hood',
      armor: 'leather_tunic',
      offhand: 'leather_quiver',
      pack: 'ranger_cloak',
    };
  }
  if (t === 'war_chariot') {
    return {
      weapon: 'recurve_bow',
      headgear: 'bronze_helm',
      armor: 'bronze_cuirass',
      offhand: 'round_shield',
      pack: 'bedroll',
    };
  }
  if (t === 'cavalry') {
    return {
      weapon: 'cavalry_lance',
      headgear: 'plumed_helm',
      armor: 'plate_mail',
      offhand: 'kite_shield',
      pack: 'banner_pole',
    };
  }
  if (t === 'knight') {
    return {
      weapon: 'cavalry_lance',
      headgear: 'greathelm',
      armor: 'horse_barding',
      offhand: 'kite_shield',
      pack: 'banner_pole',
    };
  }
  if (t === 'dragoon') {
    return {
      weapon: 'flintlock_musket',
      headgear: 'tricorn_hat',
      armor: 'uniform_coat',
      offhand: 'none',
      pack: 'ammo_pack',
    };
  }
  if (t === 'mounted_rifleman') {
    return {
      weapon: 'cavalry_carbine',
      headgear: 'tricorn_hat',
      armor: 'uniform_coat',
      offhand: 'ammo_belt',
      pack: 'ammo_pack',
    };
  }
  if (t === 'mechanized_infantry' || t === 'armored_car') {
    return {
      weapon: 'assault_rifle',
      headgear: 'tactical_helmet',
      armor: 'tactical_vest',
      offhand: 'ammo_belt',
      pack: 'tactical_pack',
    };
  }
  if (t === 'hover_cavalry') {
    return {
      weapon: 'plasma_carbine',
      headgear: 'optic_visor',
      armor: 'exo_plate',
      offhand: 'energy_cell_pack',
      pack: 'jet_pack',
    };
  }

  // Generic era-progressive infantry loadout
  if (era >= 7) {
    return {
      weapon: 'pulse_rifle',
      headgear: 'exo_visor',
      armor: 'exo_plate',
      offhand: 'holo_shield',
      pack: 'jet_pack',
    };
  }
  if (era >= 6) {
    return {
      weapon: 'assault_rifle',
      headgear: 'tactical_helmet',
      armor: 'tactical_vest',
      offhand: 'riot_shield',
      pack: 'tactical_pack',
    };
  }
  if (era >= 4) {
    return {
      weapon: 'bayonet_musket',
      headgear: 'shako_hat',
      armor: 'uniform_coat',
      offhand: 'none',
      pack: 'bedroll',
    };
  }
  if (era >= 2) {
    return {
      weapon: 'steel_sword',
      headgear: 'plumed_helm',
      armor: 'plate_mail',
      offhand: 'kite_shield',
      pack: 'banner_pole',
    };
  }
  if (era >= 1) {
    return {
      weapon: 'bronze_spear',
      headgear: 'bronze_helm',
      armor: 'bronze_cuirass',
      offhand: 'round_shield',
      pack: 'bedroll',
    };
  }
  return {
    weapon: 'spiked_club',
    headgear: 'headband',
    armor: 'pelt',
    offhand: 'wood_buckler',
    pack: 'bedroll',
  };
}

/**
 * Return all catalog items for `slot` compatible with `unitType`
 * (`'archer'`, `'infantry'`, `'firearms'`, `'mounted'`, or `'all'`).
 *
 * @param {string} unitType
 * @param {'weapon'|'headgear'|'armor'|'offhand'|'pack'} slot
 * @returns {Array<{ id: string, name: string, eraMin: number, roles: ReadonlyArray<string>, atkBonus: number, defBonus: number, rangeBonus: number, speedBonus: number }>}
 */
export function getCompatibleGearForSlot(unitType, slot) {
  const list = UNIT_GEAR_CATALOG[slot];
  if (!Array.isArray(list)) return [];
  const role = resolveUnitGearRole(unitType);
  if (role === 'all') return list.slice();
  return list.filter((item) => item.roles.includes('all') || item.roles.includes(role));
}

/**
 * Sum `{ atkBonus, defBonus, rangeBonus, speedBonus }` across all equipped slots for a unit.
 *
 * @param {string} unitType
 * @param {Partial<Record<'weapon'|'headgear'|'armor'|'offhand'|'pack', string>> | null | undefined} inventory
 * @returns {{ atkBonus: number, defBonus: number, rangeBonus: number, speedBonus: number }}
 */
export function resolveUnitInventoryStats(unitType, inventory) {
  const inv =
    inventory && typeof inventory === 'object'
      ? inventory
      : getDefaultUnitInventory(unitType, 0);

  let atkBonus = 0;
  let defBonus = 0;
  let rangeBonus = 0;
  let speedBonus = 0;

  for (let i = 0; i < UNIT_INVENTORY_SLOTS.length; i++) {
    const slot = UNIT_INVENTORY_SLOTS[i];
    const gearId = inv[slot];
    if (typeof gearId !== 'string' || !gearId) continue;
    const item = GEAR_BY_SLOT_AND_ID[slot]?.[gearId];
    if (!item) continue;
    atkBonus += Number(item.atkBonus) || 0;
    defBonus += Number(item.defBonus) || 0;
    rangeBonus += Number(item.rangeBonus) || 0;
    speedBonus += Number(item.speedBonus) || 0;
  }

  return { atkBonus, defBonus, rangeBonus, speedBonus };
}
