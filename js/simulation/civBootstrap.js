/**
 * Pure Civ+RTS world bootstrap module.
 *
 * Seeds the player civilization, starting Civic Center, Mud Hut, villagers,
 * and surrounding resource nodes on valid land tiles. No rival civilization:
 * opposing factions are only created later by the mass-war / skirmish presets.
 * Zero DOM, zero renderer/UI imports, zero circular imports.
 */

import {
  initCivState,
  allocCivId,
  placeCivBuilding,
  spawnCivUnit,
  assignResidentToHut,
  computeFactionPopStats,
} from './civUnits.js';
import { CIV_ERAS } from '../config/civRtsEras.js';
import { CIV_BUILDING_BY_ID } from '../config/civUnits.js';
import { seedCivGame } from './civGame.js';

const RESOURCE_AMOUNTS = Object.freeze({
  wood: 250,
  food: 200,
  stone: 350,
  gold: 400,
  iron: 400,
  oil: 500,
});

const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

/**
 * Clamp a coordinate safely inside the map bounds (with margin), or return rounded value
 * if `map` has no dimensions.
 * @param {object|null|undefined} map
 * @param {number} x
 * @param {number} y
 * @param {number} [margin=2]
 * @returns {{ x: number, y: number }}
 */
function clampToMap(map, x, y, margin = 2) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (!map || !Number.isInteger(map.width) || !Number.isInteger(map.height)) {
    return { x: rx, y: ry };
  }
  const m = Math.min(margin, Math.floor(Math.min(map.width, map.height) / 4));
  return {
    x: Math.max(m, Math.min(map.width - 1 - m, rx)),
    y: Math.max(m, Math.min(map.height - 1 - m, ry)),
  };
}

/**
 * Return true if `(x, y)` is a valid non-water land tile (gracefully returns true on
 * minimal test maps that omit `tiles`).
 * @param {object|null|undefined} map
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function isLandTile(map, x, y) {
  if (!map || !Number.isInteger(map.width) || !Number.isInteger(map.height)) {
    return true;
  }
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  if (!Array.isArray(map.tiles) || map.tiles.length === 0) return true;
  const tile = map.tiles[y * map.width + x];
  if (!tile) return false;
  if (tile.isWater) return false;
  if (typeof tile.terrain === 'string' && WATER_TERRAINS.has(tile.terrain)) return false;
  return true;
}

/**
 * Return true if a small square footprint around `(cx, cy)` is all non-water and flat
 * (max height difference <= 1).
 * @param {object|null|undefined} map
 * @param {number} cx
 * @param {number} cy
 * @param {number} [radius=2]
 * @returns {boolean}
 */
function isFlatLandArea(map, cx, cy, radius = 2) {
  if (!map || !Array.isArray(map.tiles) || map.tiles.length === 0) {
    return isLandTile(map, cx, cy);
  }
  let minH = Infinity;
  let maxH = -Infinity;

  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (!isLandTile(map, tx, ty)) return false;
      const tile = map.tiles[ty * map.width + tx];
      const h = Number.isFinite(tile?.height) ? tile.height : 0;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  return maxH - minH <= 1;
}

/**
 * Search in an expanding spiral around `(startX, startY)` for a flat non-water anchor tile.
 * @param {object|null|undefined} map
 * @param {number} startX
 * @param {number} startY
 * @param {number} [maxRadius=32]
 * @returns {{ x: number, y: number }}
 */
function findAnchorTile(map, startX, startY, maxRadius = 32) {
  const origin = clampToMap(map, startX, startY, 3);
  if (isFlatLandArea(map, origin.x, origin.y, 2)) return origin;

  let firstLand = isLandTile(map, origin.x, origin.y) ? origin : null;
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = origin.x + dx;
        const ty = origin.y + dy;
        if (isFlatLandArea(map, tx, ty, 2)) {
          return { x: tx, y: ty };
        }
        if (!firstLand && isLandTile(map, tx, ty)) {
          firstLand = { x: tx, y: ty };
        }
      }
    }
  }

  return firstLand || origin;
}

/**
 * Pick a valid land tile near a desired target coordinate.
 * @param {object|null|undefined} map
 * @param {number} targetX
 * @param {number} targetY
 * @param {number} [searchRadius=6]
 * @returns {{ x: number, y: number }}
 */
function findNearbyLandTile(map, targetX, targetY, searchRadius = 6) {
  const base = clampToMap(map, targetX, targetY, 1);
  if (isLandTile(map, base.x, base.y)) return base;

  for (let r = 1; r <= searchRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = base.x + dx;
        const ty = base.y + dy;
        if (isLandTile(map, tx, ty)) return { x: tx, y: ty };
      }
    }
  }
  return base;
}

/**
 * Create and register a resource node in `state.civResources`.
 * @param {object} state
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {number} [amount]
 * @returns {object}
 */
function spawnResourceNode(state, type, x, y, amount) {
  const amt = Number.isFinite(amount) ? amount : (RESOURCE_AMOUNTS[type] || 250);
  const node = {
    id: allocCivId(state),
    type,
    x,
    y,
    amount: amt,
    maxAmount: amt,
  };
  state.civResources.push(node);
  return node;
}

/**
 * Spawn `count` resource nodes of `type` distributed evenly on a ring around `(cx, cy)`.
 * @param {object} state
 * @param {string} type
 * @param {number} cx
 * @param {number} cy
 * @param {number} count
 * @param {number} minR
 * @param {number} maxR
 * @param {number} angleOffset
 * @returns {object[]}
 */
function spawnResourceRing(state, type, cx, cy, count, minR, maxR, angleOffset) {
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const angle = angleOffset + (i / count) * Math.PI * 2;
    const t = count > 1 ? (i % 3) / 2 : 0.5;
    const r = minR + (maxR - minR) * t;
    const spot = findNearbyLandTile(
      state.map,
      cx + Math.cos(angle) * r,
      cy + Math.sin(angle) * r,
      6,
    );
    nodes.push(spawnResourceNode(state, type, spot.x, spot.y));
  }
  return nodes;
}

/**
 * Create a new faction record with Stone Age starting defaults.
 * @param {{ id: number, name: string, color: string, isPlayer: boolean, capitalX: number, capitalY: number, stockpile?: object }} spec
 * @returns {object}
 */
function createFactionRecord({ id, name, color, isPlayer, capitalX, capitalY, stockpile }) {
  const startEra = CIV_ERAS[0] || { id: 'stone_age', index: 0 };
  return {
    id,
    name,
    color,
    isPlayer,
    eraIndex: startEra.index ?? 0,
    eraId: startEra.id ?? 'stone_age',
    stockpile: stockpile || {
      wood: 120,
      food: 120,
      stone: 60,
      gold: 40,
      iron: 0,
      oil: 0,
      science: 0,
      compute: 0,
    },
    unlockedTechs: [],
    activeResearch: null,
    popCap: 0,
    capitalX,
    capitalY,
  };
}

/**
 * Place a settlement's Civic Center and 1 Mud Hut around `anchor`.
 * @param {object} state
 * @param {number} factionId
 * @param {{ x: number, y: number }} anchor
 * @returns {{ civicCenter: object, huts: object[] }}
 */
function buildSettlementCore(state, factionId, anchor) {
  const ccDef = CIV_BUILDING_BY_ID.civic_center;
  const ccW = ccDef?.footprint?.w || 3;
  const ccH = ccDef?.footprint?.h || 3;

  const civicCenter = placeCivBuilding(state, {
    factionId,
    typeId: 'civic_center',
    x: anchor.x,
    y: anchor.y,
    completed: true,
  });
  civicCenter.w = ccW;
  civicCenter.h = ccH;

  const hutOffsets = [{ dx: -3, dy: 2 }];
  const huts = [];
  for (let i = 0; i < hutOffsets.length; i++) {
    const spot = findNearbyLandTile(
      state.map,
      anchor.x + hutOffsets[i].dx,
      anchor.y + hutOffsets[i].dy,
      4,
    );
    const hut = placeCivBuilding(state, {
      factionId,
      typeId: 'mud_hut',
      x: spot.x,
      y: spot.y,
      completed: true,
    });
    hut.maxResidents = Math.max(4, Number(hut.maxResidents) || 4);
    huts.push(hut);
  }

  return { civicCenter, huts };
}

/**
 * Idempotently bootstrap a Civ+RTS world with a single player settlement,
 * surrounding resources, and active starting villagers. No rival is seeded.
 * @param {object} state
 * @param {{ force?: boolean, playerName?: string, anchor?: { x: number, y: number } }} [opts={}]
 * @returns {{ playerFactionId: number, rivalFactionIds: number[], civicCenterId: number|null }}
 */
export function bootstrapCivRtsWorld(state, opts = {}) {
  if (!state || typeof state !== 'object') {
    return { playerFactionId: 1, rivalFactionIds: [], civicCenterId: null };
  }

  if (Array.isArray(state.civFactions) && state.civFactions.length > 0 && !opts.force) {
    const player = state.civFactions.find((f) => f && f.isPlayer) || state.civFactions[0];
    const playerFactionId = player ? player.id : 1;
    const rivalFactionIds = state.civFactions
      .filter((f) => f && f.id !== playerFactionId)
      .map((f) => f.id);
    const cc = Array.isArray(state.civBuildings)
      ? state.civBuildings.find(
          (b) => b && b.factionId === playerFactionId && b.typeId === 'civic_center',
        )
      : null;
    // Worlds founded before hunting (or by another path) gain their herds here.
    seedCivGame(state);
    return {
      playerFactionId,
      rivalFactionIds,
      civicCenterId: cc ? cc.id : null,
    };
  }

  if (opts.force) {
    state.civFactions = [];
    state.civBuildings = [];
    state.civUnits = [];
    state.civResources = [];
    state.civProjectiles = [];
    state.civFloatingEvents = [];
    state.civSelectedUnitIds = [];
    state.civGame = [];
    state.civGameSeeded = false;
  }

  initCivState(state);

  const mapW = Number.isInteger(state.map?.width) ? state.map.width : 96;
  const mapH = Number.isInteger(state.map?.height) ? state.map.height : 96;
  const defaultCenterX = Math.floor(mapW / 2);
  const defaultCenterY = Math.floor(mapH / 2);

  const playerAnchor =
    opts.anchor && Number.isFinite(opts.anchor.x) && Number.isFinite(opts.anchor.y)
      ? findAnchorTile(state.map, opts.anchor.x, opts.anchor.y, 16)
      : findAnchorTile(state.map, defaultCenterX, defaultCenterY, 32);

  // 1. Player Faction
  const playerFaction = createFactionRecord({
    id: 1,
    name: opts.playerName || 'First Settlement',
    color: '#2563eb',
    isPlayer: true,
    capitalX: playerAnchor.x,
    capitalY: playerAnchor.y,
    stockpile: {
      wood: 120,
      food: 120,
      stone: 60,
      gold: 40,
      iron: 0,
      oil: 0,
      science: 0,
      compute: 0,
    },
  });
  state.civFactions.push(playerFaction);

  // 2. Player Civic Center + 1 Mud Hut
  const { civicCenter: playerCC, huts: playerHuts } = buildSettlementCore(
    state,
    playerFaction.id,
    playerAnchor,
  );

  // 3. Player Initial 5 Villagers assigned to the Mud Hut
  const playerVillagers = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const vx = playerAnchor.x + 1.5 + Math.cos(angle) * 2.5;
    const vy = playerAnchor.y + 1.5 + Math.sin(angle) * 2.5;
    const hut = playerHuts[i % playerHuts.length];
    const villager = spawnCivUnit(state, {
      factionId: playerFaction.id,
      typeId: 'villager',
      x: vx,
      y: vy,
      homeBuildingId: hut ? hut.id : null,
    });
    if (villager && hut && villager.homeBuildingId !== hut.id) {
      assignResidentToHut(state, villager, hut);
    }
    if (villager) playerVillagers.push(villager);
  }

  // 4. Nearby Resource Nodes around Player Settlement
  const cx = playerAnchor.x + 1;
  const cy = playerAnchor.y + 1;
  const woodNodes = spawnResourceRing(state, 'wood', cx, cy, 8, 4, 10, 0.2);
  const foodNodes = spawnResourceRing(state, 'food', cx, cy, 4, 4, 9, 0.7);
  spawnResourceRing(state, 'stone', cx, cy, 3, 7, 12, 1.1);
  spawnResourceRing(state, 'gold', cx, cy, 2, 10, 15, 0.5);
  spawnResourceRing(state, 'iron', cx, cy, 2, 14, 22, 1.8);
  spawnResourceRing(state, 'oil', cx, cy, 2, 14, 22, 3.3);

  // 5. Assign 2 starting villagers to wood and 2 to food for immediate lively activity
  for (let i = 0; i < 2; i++) {
    if (playerVillagers[i] && woodNodes[i]) {
      playerVillagers[i].targetResourceId = woodNodes[i].id;
      playerVillagers[i].action = 'walk';
    }
  }
  for (let i = 0; i < 2; i++) {
    const v = playerVillagers[2 + i];
    if (v && foodNodes[i]) {
      v.targetResourceId = foodNodes[i].id;
      v.action = 'walk';
    }
  }

  // 6. Deer herds on graze land > 8 tiles out (hunting; civGame.js)
  seedCivGame(state);

  computeFactionPopStats(state, playerFaction.id);

  state.civStats = {
    transitBoardings: 0,
    transitDeliveries: 0,
    transitCommerceGold: 0,
    transitCargoDelivered: 0,
    resourcesGathered: 0,
    unitsTrained: 0,
    battlesWon: 0,
    deerHunted: 0,
  };

  return {
    playerFactionId: 1,
    rivalFactionIds: [],
    civicCenterId: playerCC.id,
  };
}
