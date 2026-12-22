/**
 * Battle Lab: 10 v 10 up to 2000 v 2000 unit-type battles on a flat arena, shared by the live game (`?battle=<id>`) and the
 * headless report tool (tools/combat/battle-sim.mjs), so what you watch is what the report measures.
 *
 * Setup: the whole map becomes flat grass; two equal-sized blocks start 16 tiles apart (melee/armour in front,
 * ranged behind, siege/support at the back); barracks behind each block keep its units supplied.
 * Both factions are player-controlled (the rival AI stays out); both get an attack-move to the enemy rear, and
 * tickBattleLab re-sends idle units towards the enemy centre every 5 s. Zero DOM, zero renderer/UI imports.
 */
import { initCivState, spawnCivUnit, issueUnitOrder, placeCivBuilding, computeFactionPopStats } from '../units/civUnits.js';
import { initCivDiplomacy, setDiplomacyState } from '../ai/civDiplomacy.js';
import { invalidateCivPathCache } from '../units/civPathfinder.js';
import { CIV_UNIT_BY_ID, CIV_UNIT_TYPES, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';

/** Re-send idle units towards the enemy centre this often (ticks; 5 s at 1x). */
export const BATTLE_LAB_REORDER_TICKS = 200;
/** Give up after this many ticks (5 game minutes at 1x). */
export const BATTLE_LAB_MAX_TICKS = 12000;
/** Gap between the two front ranks (tiles). */
const FRONT_GAP = 16;
const PITCH = 1.1;
/** Columns per block: 12 for 100-unit armies (9 ranks), 56 for 500-unit armies (9 ranks, a 62-tile front). */
const colsFor = (n) => (n > 150 ? 56 : 12);
/** Supply reach of a barracks (simulation/civ/combat/civSupply.js FRIENDLY_BUILDING_SUPPLY_RADIUS), measured from the building centre. */
const SUPPLY_REACH = 12;
/** Barracks spacing along the rear line, so every unit in the block is within SUPPLY_REACH. */
const SUPPLY_SPACING = 7;

/** Support units that change a battle (heal, command aura, supply); other civilians are economy units. */
const BATTLE_SUPPORT = new Set(['general', 'monk', 'supply_wagon']);
/** Every land and air unit type that fights, plus battle support (naval units need water; the arena is dry). */
export const BATTLE_LAB_ALL_TYPES = Object.freeze(CIV_UNIT_TYPES
  .filter((u) => u.domain !== 'naval' && ((u.role !== 'civilian' && (Number(u.attack) || 0) > 0) || BATTLE_SUPPORT.has(u.id)))
  .map((u) => u.id));
const ERA_ORDER = Object.freeze(CIV_ERAS.map((e) => e.id));

/**
 * Split `total` units over `types` in proportion to `weight(type)` (largest remainder), at least 1 of each.
 * @param {string[]} types
 * @param {number} total
 * @param {(typeId: string) => number} [weight]
 * @returns {Record<string, number>}
 */
export function battleLabAllocate(types, total, weight = () => 1) {
  const w = types.map((t) => Math.max(0.0001, Number(weight(t)) || 0));
  const spare = total - types.length;
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (x / sum) * spare);
  const n = raw.map((x) => 1 + Math.floor(x));
  let left = total - n.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k++, left--) n[order[k % order.length][1]]++;
  const out = {};
  types.forEach((t, i) => { out[t] = n[i]; });
  return out;
}
const eraOf = (t) => ERA_ORDER.indexOf(CIV_UNIT_BY_ID[t]?.eraId);
const GUNPOWDER = ERA_ORDER.indexOf('gunpowder_maritime');
const OLD_TYPES = BATTLE_LAB_ALL_TYPES.filter((t) => eraOf(t) < GUNPOWDER);
const NEW_TYPES = BATTLE_LAB_ALL_TYPES.filter((t) => eraOf(t) >= GUNPOWDER);
const isSupport = (t) => BATTLE_SUPPORT.has(t);
/** Even spread; support units (general, monk, supply wagon) at a third of a combat type's share. */
const evenWeight = (t) => (isSupport(t) ? 0.34 : 1);

const STONE_ARMY = Object.freeze({ clubman: 175, spearman: 175, stone_age_archer: 120, oldman: 15, shaman: 14, chieftain: 1 });
/** 1000 v 1000 Stone Age mirror: STONE_ARMY doubled, keeping the single Chieftain (351+350+240+30+28+1 = 1000). */
const STONE_2K_ARMY = Object.freeze({ clubman: 351, spearman: 350, stone_age_archer: 240, oldman: 30, shaman: 28, chieftain: 1 });
/** 2000 v 2000 Stone Age mirror: STONE_ARMY x4, keeping the single Chieftain (702+701+480+60+56+1 = 2000). */
const STONE_4K_ARMY = Object.freeze({ clubman: 702, spearman: 701, stone_age_archer: 480, oldman: 60, shaman: 56, chieftain: 1 });
/** Small inspection army: every Stone Age combat type, 10 per side (3+2+2+1+1+1). */
const STONE_10_ARMY = Object.freeze({ clubman: 3, spearman: 2, stone_age_archer: 2, oldman: 1, shaman: 1, chieftain: 1 });
const sc = (o) => Object.freeze({ ...o, blue: Object.freeze(o.blue), red: Object.freeze(o.red) });
export const BATTLE_LAB_SCENARIOS = Object.freeze([
  sc({ id: 'stone_mirror', era: 'Stone Age', title: 'Mirror match (fairness check)',
    why: 'Identical armies. A lopsided result means bias in the simulation, not unit strength.',
    blue: { clubman: 60, spearman: 40 }, red: { clubman: 60, spearman: 40 } }),
  sc({ id: 'stone_10v10', era: 'Stone Age', title: 'Stone Age 10 v 10 (animation check)',
    why: '10 v 10 inspection mirror: 3 Clubmen, 2 Spearmen, 2 Archers, 1 Old Man, 1 Shaman and 1 Chieftain per side.',
    blue: STONE_10_ARMY, red: STONE_10_ARMY }),
  sc({ id: 'stone_spear_vs_club', era: 'Stone Age', title: 'Spearmen vs Clubmen',
    why: 'Spearman: 70 HP, 9 attack, 1 armor. Clubman: 55 HP, 7 attack, 0 armor.',
    blue: { spearman: 100 }, red: { clubman: 100 } }),
  sc({ id: 'stone_raid_villagers', era: 'Stone Age', title: 'Clubmen raid 100 Villagers',
    why: 'Villagers fight back (3 attack, 40 HP), but only against the unit that hit them.',
    blue: { clubman: 100 }, red: { villager: 100 } }),
  sc({ id: 'pikes_vs_knights', era: 'Counter', title: 'Pikemen vs Knights',
    why: 'Pikeman x1.8 vs cavalry (95 HP, 2 armor) against Knights (210 HP, 7 armor, 28 attack).',
    blue: { pikeman: 100 }, red: { knight: 100 } }),
  sc({ id: 'archers_vs_champions', era: 'Counter', title: 'Archers vs Champions',
    why: 'Archers (range 5, x1.35 vs infantry) against heavy infantry (145 HP, 5 armor).',
    blue: { archer: 100 }, red: { champion: 100 } }),
  sc({ id: 'classical_combined', era: 'Iron / Classical', title: 'Classical combined arms',
    why: 'Pike wall + archers + camels + elephants against skirmishers, camel archers, pikes and elephants.',
    blue: { pikeman: 40, archer: 30, camel_rider: 20, war_elephant: 10 },
    red: { skirmisher: 30, camel_archer: 30, pikeman: 25, war_elephant: 15 } }),
  sc({ id: 'medieval_combined', era: 'Medieval', title: 'Medieval combined arms',
    why: 'Pikes, crossbows, knights and mangonels against champions, hussars, crossbows and elephants.',
    blue: { pikeman: 30, crossbowman: 30, knight: 25, champion: 10, mangonel: 5 },
    red: { champion: 40, hussar: 30, crossbowman: 20, war_elephant: 10 } }),
  sc({ id: 'gunpowder_vs_medieval', era: 'Gunpowder vs Medieval', title: 'Muskets and cannon vs knights',
    why: 'A gunpowder army against a medieval one of the same size.',
    blue: { musketeer: 60, dragoon: 25, field_cannon: 15 },
    red: { knight: 40, champion: 30, crossbowman: 30 } }),
  sc({ id: 'modern_combined', era: 'Modern', title: 'Armour vs anti-armour infantry',
    why: 'Tanks, IFVs, machine guns, AA and artillery against anti-tank squads, helicopters, snipers and commandos.',
    blue: { battle_tank: 20, mechanized_infantry: 30, machine_gunner: 30, aa_gun: 10, artillery: 10 },
    red: { anti_tank_squad: 30, attack_helicopter: 20, sniper: 20, commando: 30 } }),
  sc({ id: 'mass_stone_mirror', era: '500 v 500', title: 'Stone Age mirror',
    why: 'Each army has one Chieftain, Shamans, elders, archers and a front line of Clubmen and Spearmen.',
    blue: STONE_ARMY, red: STONE_ARMY }),
  sc({ id: 'mass2k_stone_mirror', era: '1000 v 1000', title: 'Stone Age mirror (1000 v 1000)',
    why: 'STONE_ARMY doubled: one Chieftain, 28 Shamans, 30 elders, 240 archers and 701 Clubmen and Spearmen per side.',
    blue: STONE_2K_ARMY, red: STONE_2K_ARMY }),
  sc({ id: 'mass4k_stone_mirror', era: '2000 v 2000', title: 'Stone Age mirror (2000 v 2000)',
    why: 'STONE_ARMY times four: one Chieftain, 56 Shamans, 60 elders, 480 archers and 1403 Clubmen and Spearmen per side.',
    blue: STONE_4K_ARMY, red: STONE_4K_ARMY }),
  sc({ id: 'mass_all_mirror', era: '500 v 500', title: 'Every unit type, mirror',
    why: 'Both armies field all ' + BATTLE_LAB_ALL_TYPES.length + ' land and air unit types from Stone Age to Singularity, in the same numbers.',
    blue: battleLabAllocate(BATTLE_LAB_ALL_TYPES, 500, evenWeight), red: battleLabAllocate(BATTLE_LAB_ALL_TYPES, 500, evenWeight) }),
  sc({ id: 'mass_all_melee_vs_ranged', era: '500 v 500', title: 'Every unit type: shock army vs fire army',
    why: 'Both armies have every unit type. Blue leans on melee, cavalry and armour (x3); Red on ranged, firearms and siege (x3).',
    blue: battleLabAllocate(BATTLE_LAB_ALL_TYPES, 500, (t) => (isSupport(t) ? 0.34 : battleLabRank(t) === 0 ? 3 : 1)),
    red: battleLabAllocate(BATTLE_LAB_ALL_TYPES, 500, (t) => (isSupport(t) ? 0.34 : battleLabRank(t) >= 1 ? 3 : 1)) }),
  sc({ id: 'mass_ancient_vs_modern', era: '500 v 500', title: 'Ancient and medieval vs gunpowder and modern',
    why: 'Blue: every unit type from the Stone Age to the Medieval era (' + OLD_TYPES.length + ' types). Red: every type from Gunpowder to Singularity (' + NEW_TYPES.length + ' types).',
    blue: battleLabAllocate(OLD_TYPES, 500, evenWeight), red: battleLabAllocate(NEW_TYPES, 500, evenWeight) }),
]);
export const BATTLE_LAB_BY_ID = Object.freeze(Object.fromEntries(BATTLE_LAB_SCENARIOS.map((s) => [s.id, s])));

/** Formation rank: 0 front (melee, armour, air), 1 ranged, 2 siege / support. */
export function battleLabRank(typeId) {
  const d = CIV_UNIT_BY_ID[typeId];
  if (!d) return 1;
  if (d.role === 'siege' || (d.role === 'civilian' && d.unitClass === 'support')) return 2;
  if ((Number(d.range) || 0) >= 2.5 && d.role !== 'armor' && d.role !== 'air_ai') return 1;
  return 0;
}

/** Era index (CIV_ERAS) an army is drawn in: the latest era among its unit types. */
function armyEraIndex(comp) {
  let best = 0;
  for (const t of Object.keys(comp)) {
    const i = CIV_ERAS.findIndex((e) => e.id === CIV_UNIT_BY_ID[t]?.eraId);
    if (i > best) best = i;
  }
  return best;
}

/** Whole map: flat grass, no trees, rocks, water or deposits (a clean arena, like the mass-war preset). */
function flattenArena(state) {
  const map = state.map;
  if (!map || !Array.isArray(map.tiles)) return { width: 112, height: 112 };
  for (const t of map.tiles) {
    if (!t) continue;
    t.terrain = 'grass';
    t.height = 0;
    t.isWater = false;
    t.trees = 0;
    t.wilderness = false;
    t.rail = 0;
    t.road = 0;
    t.building = null;
    t.owner = null;
    if ('deposit' in t) t.deposit = null;
  }
  state.civTrees = {};
  return { width: map.width, height: map.height };
}

function spawnBlock(state, factionId, comp, frontX, dir, midY, ids, axisX) {
  const types = [];
  // only unit types that exist in CIV_UNIT_BY_ID: an unknown id would spawn a unit with no stats that never fights
  for (const [t, n] of Object.entries(comp)) if (CIV_UNIT_BY_ID[t]) for (let i = 0; i < n; i++) types.push(t);
  // rank first (front / ranged / siege), then interleave types so each rank mixes its unit types
  const seen = {};
  const key = types.map((t) => { seen[t] = (seen[t] || 0) + 1; return [battleLabRank(t), seen[t], t]; });
  key.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  const COLS = colsFor(types.length);
  const rows = Math.ceil(types.length / COLS);
  // Put the lone commander in the middle of the formation, not at the far end of the first rank.
  if (comp.chieftain === 1) {
    const chief = key.findIndex(([, , t]) => t === 'chieftain');
    const centre = Math.floor(rows / 2) * COLS + Math.floor(COLS / 2);
    if (chief >= 0 && centre < key.length) [key[chief], key[centre]] = [key[centre], key[chief]];
  }
  key.forEach(([, , t], i) => {
    const row = Math.floor(i / COLS);
    const col = i % COLS;
    const u = spawnCivUnit(state, { factionId, typeId: t, x: frontX - dir * row * PITCH, y: midY + (col - (COLS - 1) / 2) * PITCH });
    if (u) {
      u.dir = dir > 0 ? 0 : 4;
      u.supplied = true;
      ids.push(u.id);
    }
  });
  // Supply: a line of barracks just behind the last rank, every SUPPLY_SPACING tiles, centred so that the front rank
  // is within SUPPLY_REACH. Positions are computed for the west block and mirrored exactly (by building centre, which
  // is what civSupply measures from) for the east block, so neither side is better supplied.
  const fp = CIV_BUILDING_BY_ID.barracks?.footprint || { w: 3, h: 2 };
  const back = (rows - 1) * PITCH;
  const centreBehindFront = back + 2.5;
  const westFront = dir > 0 ? frontX : 2 * axisX - frontX;
  const westX = Math.round(westFront - centreBehindFront - fp.w / 2);
  const x = dir > 0 ? westX : 2 * axisX - westX - fp.w;
  const halfW = ((COLS - 1) * PITCH) / 2;
  const n = Math.max(2, Math.ceil((2 * halfW) / SUPPLY_SPACING) + 1);
  for (let i = 0; i < n; i++) {
    const dy = -halfW + (2 * halfW * i) / (n - 1);
    placeCivBuilding(state, { factionId, typeId: 'barracks', x, y: Math.round(midY + dy - fp.h / 2), completed: true });
  }
  void SUPPLY_REACH;
}

/**
 * Replace the Civ+RTS world with a Battle Lab scenario.
 * @param {object} state
 * @param {{ id: string, blueLeft?: boolean, blueFirst?: boolean }} opts  blueFirst: Blue units are spawned (and so
 *   processed each tick) before Red's; blueLeft: Blue starts on the west side.
 * @returns {{ ok: boolean, reason?: string, id?: string, blueCount?: number, redCount?: number, centerX?: number, centerY?: number }}
 */
export function createBattleLabScenario(state, opts = {}) {
  const def = BATTLE_LAB_BY_ID[opts?.id];
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  if (!def) return { ok: false, reason: 'unknown_battle' };
  const blueLeft = opts.blueLeft !== false;
  const blueFirst = opts.blueFirst !== false;

  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  state.settings.civRtsMode = true;
  if (!state.civRts || typeof state.civRts !== 'object' || Array.isArray(state.civRts)) state.civRts = {};
  if (!state.civRts.wonderTimers || typeof state.civRts.wonderTimers !== 'object') state.civRts.wonderTimers = {};

  state.civFactions = [];
  state.civBuildings = [];
  state.civUnits = [];
  state.civResources = [];
  state.civProjectiles = [];
  state.civFloatingEvents = [];
  state.civSelectedUnitIds = [];
  state.civGame = [];
  state.civGameSeeded = true; // no deer herds on the arena
  state.civVictory = null;
  state.nextCivId = Math.max(1, Number(state.nextCivId) || 1);
  initCivState(state);

  const { width, height } = flattenArena(state);
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  // Mirror axis x = cx. The 0.45 offset keeps every rank off whole-tile x values (pitch 1.1), so a unit and its mirror
  // image always fall in mirrored tiles (floor(x) of an integer x would put one of them a tile off).
  const leftFront = cx - FRONT_GAP / 2 - 0.45;
  const rightFront = cx + FRONT_GAP / 2 + 0.45;

  const faction = (id, name, color, comp) => ({
    id, name, color, isPlayer: true, eraIndex: armyEraIndex(comp), eraId: CIV_ERAS[armyEraIndex(comp)]?.id,
    stockpile: {}, unlockedTechs: [], activeResearch: null, popCap: 0, capitalX: cx, capitalY: cy,
    battleLab: true, // raises the unit limit (simulation/civ/units/civUnits.js simUnitCap)
  });
  state.civFactions.push(faction(1, 'Blue', '#2563eb', def.blue), faction(2, 'Red', '#dc2626', def.red));
  initCivDiplomacy(state, { defaultState: 'war' });
  setDiplomacyState(state, 1, 2, 'war');

  const ids = { 1: [], 2: [] };
  const isLeft = (fid) => (fid === 1) === blueLeft;
  for (const fid of blueFirst ? [1, 2] : [2, 1]) {
    spawnBlock(state, fid, fid === 1 ? def.blue : def.red, isLeft(fid) ? leftFront : rightFront, isLeft(fid) ? 1 : -1, cy, ids[fid], cx);
  }
  for (const fid of [1, 2]) {
    issueUnitOrder(state, ids[fid], { type: 'attack_move', x: isLeft(fid) ? rightFront + 12 : leftFront - 12, y: cy });
  }
  computeFactionPopStats(state, 1);
  computeFactionPopStats(state, 2);
  invalidateCivPathCache(state);
  state.civTerritoryDirty = true;
  state.civRts.territoryDirty = true;

  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  state.civRts.battleLab = {
    id: def.id, title: def.title, blueLeft, blueFirst,
    startTick: tick, endTick: null, winner: null, timedOut: false,
    start: { 1: ids[1].length, 2: ids[2].length }, alive: { 1: ids[1].length, 2: ids[2].length },
  };
  return { ok: true, id: def.id, blueCount: ids[1].length, redCount: ids[2].length, centerX: cx, centerY: cy };
}

const aliveUnit = (u) => u && u.action !== 'dead' && (Number(u.hp) || 0) > 0;

/**
 * Per-tick Battle Lab bookkeeping (no-op without an active lab): alive counts, end of battle, and every
 * BATTLE_LAB_REORDER_TICKS an attack-move for idle units towards the enemy centre (as a player would).
 * @param {object} state
 */
export function tickBattleLab(state) {
  const lab = state?.civRts?.battleLab;
  if (!lab || lab.endTick != null || !Array.isArray(state.civUnits)) return;
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  const alive = { 1: 0, 2: 0 };
  const sum = { 1: [0, 0], 2: [0, 0] };
  for (const u of state.civUnits) {
    if (!aliveUnit(u) || (u.factionId !== 1 && u.factionId !== 2)) continue;
    alive[u.factionId]++;
    sum[u.factionId][0] += u.x;
    sum[u.factionId][1] += u.y;
  }
  lab.alive = alive;
  if (alive[1] === 0 || alive[2] === 0) {
    lab.endTick = tick;
    lab.winner = alive[1] > 0 ? 1 : alive[2] > 0 ? 2 : 0;
    return;
  }
  if (tick - lab.startTick >= BATTLE_LAB_MAX_TICKS) {
    lab.endTick = tick;
    lab.winner = 0;
    lab.timedOut = true;
    return;
  }
  if ((tick - lab.startTick) % BATTLE_LAB_REORDER_TICKS !== 0 || tick === lab.startTick) return;
  for (const fid of [1, 2]) {
    const foe = 3 - fid;
    const tx = sum[foe][0] / alive[foe];
    const ty = sum[foe][1] / alive[foe];
    const idle = [];
    for (const u of state.civUnits) {
      if (aliveUnit(u) && u.factionId === fid && u.action === 'idle' && (Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0) > 0) idle.push(u.id);
    }
    if (idle.length) issueUnitOrder(state, idle, { type: 'attack_move', x: tx, y: ty });
  }
}
