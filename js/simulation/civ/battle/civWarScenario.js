/**
 * Pure Civ+RTS 500 vs 500 Mass War Scenario Generator.
 *
 * Seeds two opposing Era-5 combined-arms civilizations (Blue Coalition vs Red
 * Dominion) at war with forward Civic Centers, Supply Depots, multi-rank
 * tactical formations totaling 1,000 combat units, and immediate attack-move
 * orders across the central battlefield. Zero DOM, zero `performance.now`,
 * zero renderer/UI imports.
 */

import {
  initCivState,
  placeCivBuilding,
  spawnCivUnit,
  issueUnitOrder,
  computeFactionPopStats,
} from '../units/civUnits.js';
import { initCivDiplomacy, setDiplomacyState } from '../ai/civDiplomacy.js';
import { rebuildCivTerritory } from '../world/civTerritory.js';
import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';
import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';

const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

const TACTICAL_RANKS = Object.freeze([
  Object.freeze({
    name: 'infantry',
    share: 0.28,
    // only unit types that exist in CIV_UNIT_TYPES ('swordsman' never did: it spawned with no stats and stood still)
    types: Object.freeze(['pikeman', 'champion', 'skirmisher']),
  }),
  Object.freeze({
    name: 'ranged_firearms',
    share: 0.30,
    types: Object.freeze([
      'archer',
      'crossbowman',
      'musketeer',
      'rifleman',
      'sniper',
      'machine_gunner',
      'flamethrower',
    ]),
  }),
  Object.freeze({
    name: 'mounted_armor',
    share: 0.24,
    types: Object.freeze([
      'horse_archer',
      'knight',
      'dragoon',
      'mounted_rifleman',
      'war_elephant',
      'battle_tank',
      'mechanized_infantry',
    ]),
  }),
  Object.freeze({
    name: 'siege_support_air',
    share: 0.18,
    types: Object.freeze([
      'trebuchet',
      'bombard_cannon',
      'aa_gun',
      'general',
      'monk',
      'supply_wagon',
      'attack_helicopter',
    ]),
  }),
]);

/**
 * Clamp a coordinate inside `[margin, size - 1 - margin]`.
 * @param {number} val
 * @param {number} size
 * @param {number} [margin=2]
 * @returns {number}
 */
function clampCoord(val, size, margin = 2) {
  const s = Math.max(4, Math.floor(size));
  const m = Math.min(margin, Math.floor(s / 4));
  return Math.max(m, Math.min(s - 1 - m, Math.round(val)));
}

/**
 * Return true when `(x, y)` is a valid non-water tile on `grid` (or if `grid` has no tiles).
 * @param {object|null|undefined} grid
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function isLandTile(grid, x, y) {
  if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height)) return true;
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return false;
  if (!Array.isArray(grid.tiles) || grid.tiles.length === 0) return true;
  const tile = grid.tiles[y * grid.width + x];
  if (!tile) return false;
  if (tile.isWater) return false;
  if (typeof tile.terrain === 'string' && WATER_TERRAINS.has(tile.terrain)) return false;
  return true;
}

/**
 * Find the nearest non-water tile to `(targetX, targetY)` clamped safely within `grid`.
 * @param {object|null|undefined} grid
 * @param {number} width
 * @param {number} height
 * @param {number} targetX
 * @param {number} targetY
 * @param {number} [maxRadius=12]
 * @returns {{ x: number, y: number }}
 */
function findLandSpot(grid, width, height, targetX, targetY, maxRadius = 12) {
  const bx = clampCoord(targetX, width, 3);
  const by = clampCoord(targetY, height, 3);
  if (isLandTile(grid, bx, by)) return { x: bx, y: by };

  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = clampCoord(bx + dx, width, 2);
        const ty = clampCoord(by + dy, height, 2);
        if (isLandTile(grid, tx, ty)) return { x: tx, y: ty };
      }
    }
  }
  return { x: bx, y: by };
}

/**
 * Build an array of `perSide` unit type IDs grouped by tactical rank from front to back.
 * @param {number} perSide
 * @returns {Array<{ rankIndex: number, types: string[] }>}
 */
function buildRankPlan(perSide) {
  const counts = TACTICAL_RANKS.map((r) => Math.floor(perSide * r.share));
  let assigned = counts.reduce((a, b) => a + b, 0);
  let idx = 0;
  while (assigned < perSide) {
    counts[idx % counts.length] += 1;
    assigned += 1;
    idx += 1;
  }

  return TACTICAL_RANKS.map((rank, rIdx) => {
    const n = counts[rIdx];
    // only real unit types: an unknown id would spawn a unit with no stats that never fights
    const known = rank.types.filter((t) => CIV_UNIT_BY_ID[t]);
    const list = new Array(known.length ? n : 0);
    for (let i = 0; i < list.length; i++) {
      list[i] = known[i % known.length];
    }
    return { rankIndex: rIdx, types: list };
  });
}

/**
 * Spawn a faction's multi-rank combined-arms army facing `dirSign` (+1 = east, -1 = west).
 * @param {object} state
 * @param {{ factionId: number, frontX: number, dirSign: number, midY: number, width: number, height: number, grid: object|null|undefined, perSide: number }} spec
 * @returns {number[]} Spawned unit IDs.
 */
function spawnArmyFormation(state, { factionId, frontX, dirSign, midY, width, height, grid, perSide }) {
  const plan = buildRankPlan(perSide);
  const unitIds = [];
  const maxSpanY = Math.max(8, Math.min(height - 8, 56));
  const rowPitch = 1.05;
  const colPitch = 1.45;
  let rankOffsetX = 0;

  for (let r = 0; r < plan.length; r++) {
    const types = plan[r].types;
    if (types.length === 0) continue;

    const rowsPerCol = Math.max(6, Math.min(types.length, Math.floor(maxSpanY / rowPitch)));
    const cols = Math.ceil(types.length / rowsPerCol);

    for (let i = 0; i < types.length; i++) {
      const col = Math.floor(i / rowsPerCol);
      const row = i % rowsPerCol;
      const rowsInThisCol = Math.min(rowsPerCol, types.length - col * rowsPerCol);

      // Center each column vertically around midY and step backward away from enemy
      const rawX = frontX - dirSign * (rankOffsetX + col * colPitch);
      const rawY = midY + (row - (rowsInThisCol - 1) * 0.5) * rowPitch;

      const x = Math.max(2, Math.min(width - 3, rawX));
      const y = Math.max(2, Math.min(height - 3, rawY));
      const spot = isLandTile(grid, Math.round(x), Math.round(y))
        ? { x, y }
        : findLandSpot(grid, width, height, x, y, 6);

      const u = spawnCivUnit(state, {
        factionId,
        typeId: types[i],
        x: spot.x,
        y: spot.y,
      });
      if (u) {
        u.dir = dirSign > 0 ? 0 : 4;
        unitIds.push(u.id);
      }
    }

    rankOffsetX += cols * colPitch + 1.8;
  }

  return unitIds;
}

/**
 * Create a 500 vs 500 combined-arms mass battle scenario with Blue Coalition vs Red
 * Dominion at war, forward Civic Centers & Supply Depots on opposite sides of the
 * map, multi-rank tactical formations, and immediate attack-move orders.
 *
 * @param {object} state
 * @param {{ perSide?: number, eraIndex?: number }} [opts={}]
 * @returns {{ ok: boolean, blueCount: number, redCount: number, totalUnits: number }}
 */
export function createMassBattleScenario(state, opts = {}) {
  if (!state || typeof state !== 'object') {
    return { ok: false, blueCount: 0, redCount: 0, totalUnits: 0 };
  }

  const perSide = Number.isFinite(opts?.perSide)
    ? Math.max(1, Math.min(750, Math.floor(opts.perSide)))
    : 500;
  const eraIndex = Number.isFinite(opts?.eraIndex)
    ? Math.max(0, Math.min(CIV_ERAS.length - 1, Math.floor(opts.eraIndex)))
    : 5;
  const era = CIV_ERAS[eraIndex] || CIV_ERAS[0];

  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  state.settings.civRtsMode = true;

  if (!state.civRts || typeof state.civRts !== 'object' || Array.isArray(state.civRts)) {
    state.civRts = {};
  }
  if (!state.civRts.wonderTimers || typeof state.civRts.wonderTimers !== 'object') {
    state.civRts.wonderTimers = {};
  }
  state.civRts.territoryDirty = true;
  if (state.history10k?.enabled) state.civRts.massWar = true; // no longer a campaign match (campaignMatch.js)

  // Reset Civ+RTS entity containers cleanly for the mass battle
  state.civFactions = [];
  state.civBuildings = [];
  state.civUnits = [];
  state.civResources = [];
  state.civProjectiles = [];
  state.civFloatingEvents = [];
  state.civSelectedUnitIds = [];
  state.civGame = [];
  state.civGameSeeded = false;
  state.nextCivId = 1;
  initCivState(state);

  const grid = state.grid || state.map;
  const width = Number.isInteger(grid?.width) && grid.width > 0 ? grid.width : 128;
  const height = Number.isInteger(grid?.height) && grid.height > 0 ? grid.height : 128;
  const midX = Math.floor(width * 0.5);
  const midY = Math.floor(height * 0.5);

  const baseOffset = Math.max(14, Math.floor(width * 0.36));
  const blueBase = findLandSpot(grid, width, height, midX - baseOffset, midY, 12);
  const redBase = findLandSpot(grid, width, height, midX + baseOffset, midY, 12);

  const warStockpile = () => ({
    wood: 5000,
    food: 5000,
    stone: 3000,
    gold: 5000,
    iron: 4000,
    oil: 3000,
    science: 2000,
    compute: 1000,
  });

  state.civFactions.push(
    {
      id: 1,
      name: 'Blue Coalition',
      color: '#2563eb',
      isPlayer: true,
      eraIndex,
      eraId: era?.id || 'modern_information',
      stockpile: warStockpile(),
      unlockedTechs: [],
      activeResearch: null,
      popCap: 0,
      capitalX: blueBase.x,
      capitalY: blueBase.y,
    },
    {
      id: 2,
      name: 'Red Dominion',
      color: '#dc2626',
      isPlayer: false,
      eraIndex,
      eraId: era?.id || 'modern_information',
      stockpile: warStockpile(),
      unlockedTechs: [],
      activeResearch: null,
      popCap: 0,
      capitalX: redBase.x,
      capitalY: redBase.y,
    },
  );

  // Set Blue vs Red to war stance
  initCivDiplomacy(state, { defaultState: 'war' });
  setDiplomacyState(state, 1, 2, 'war');

  // Place forward Civic Centers + Supply Depots (Barracks + Watchtower) on opposite sides
  const ccW = CIV_BUILDING_BY_ID.civic_center?.footprint?.w || 3;
  const ccH = CIV_BUILDING_BY_ID.civic_center?.footprint?.h || 3;

  const blueCC = placeCivBuilding(state, {
    factionId: 1,
    typeId: 'civic_center',
    x: clampCoord(blueBase.x, width - ccW, 2),
    y: clampCoord(blueBase.y, height - ccH, 2),
    completed: true,
  });
  const blueDepot = findLandSpot(grid, width, height, blueCC.x + 4, blueCC.y - 3, 6);
  placeCivBuilding(state, {
    factionId: 1,
    typeId: 'barracks',
    x: clampCoord(blueDepot.x, width - 3, 1),
    y: clampCoord(blueDepot.y, height - 2, 1),
    completed: true,
  });
  const blueOutpost = findLandSpot(grid, width, height, blueCC.x + 5, blueCC.y + 4, 6);
  placeCivBuilding(state, {
    factionId: 1,
    typeId: 'watchtower',
    x: clampCoord(blueOutpost.x, width - 1, 1),
    y: clampCoord(blueOutpost.y, height - 1, 1),
    completed: true,
  });

  const redCC = placeCivBuilding(state, {
    factionId: 2,
    typeId: 'civic_center',
    x: clampCoord(redBase.x, width - ccW, 2),
    y: clampCoord(redBase.y, height - ccH, 2),
    completed: true,
  });
  const redDepot = findLandSpot(grid, width, height, redCC.x - 5, redCC.y - 3, 6);
  placeCivBuilding(state, {
    factionId: 2,
    typeId: 'barracks',
    x: clampCoord(redDepot.x, width - 3, 1),
    y: clampCoord(redDepot.y, height - 2, 1),
    completed: true,
  });
  const redOutpost = findLandSpot(grid, width, height, redCC.x - 6, redCC.y + 4, 6);
  placeCivBuilding(state, {
    factionId: 2,
    typeId: 'watchtower',
    x: clampCoord(redOutpost.x, width - 1, 1),
    y: clampCoord(redOutpost.y, height - 1, 1),
    completed: true,
  });

  // Spawn multi-rank combined-arms armies facing each other across the central battlefield
  const frontGap = Math.max(4, Math.min(8, Math.floor(width * 0.06)));
  const blueFrontX = Math.max(4, midX - frontGap);
  const redFrontX = Math.min(width - 5, midX + frontGap);

  const blueIds = spawnArmyFormation(state, {
    factionId: 1,
    frontX: blueFrontX,
    dirSign: 1,
    midY,
    width,
    height,
    grid,
    perSide,
  });

  const redIds = spawnArmyFormation(state, {
    factionId: 2,
    frontX: redFrontX,
    dirSign: -1,
    midY,
    width,
    height,
    grid,
    perSide,
  });

  // Issue immediate attack_move orders toward the opposing front line
  issueUnitOrder(state, blueIds, { type: 'attack_move', x: redFrontX, y: midY });
  issueUnitOrder(state, redIds, { type: 'attack_move', x: blueFrontX, y: midY });

  computeFactionPopStats(state, 1);
  computeFactionPopStats(state, 2);
  rebuildCivTerritory(state);
  state.civTerritoryDirty = true;

  state.civStats = {
    transitBoardings: 0,
    transitDeliveries: 0,
    resourcesGathered: 0,
    unitsTrained: 0,
    battlesWon: 0,
  };

  return {
    ok: true,
    blueCount: blueIds.length,
    redCount: redIds.length,
    totalUnits: blueIds.length + redIds.length,
  };
}
