/**
 * Pure Civ+RTS Skirmish Map Presets module.
 *
 * Sculpts terrain, seeds starting settlements, naval/military forces, resources,
 * and optional Layer 2 spline road spines for 4 distinct tactical presets.
 * Zero DOM, zero `performance.now`, zero UI/renderer imports.
 */

import {
  initCivState,
  allocCivId,
  placeCivBuilding,
  spawnCivUnit,
  computeFactionPopStats,
} from '../units/civUnits.js';
import { initCivDiplomacy, setDiplomacyState, toggleTradePact } from '../ai/civDiplomacy.js';
import { rebuildCivTerritory } from '../world/civTerritory.js';
import { createMassBattleScenario } from './civWarScenario.js';
import { initSplineNet, buildSplineChain } from '../../transport/spline/splineNet.js';
import { buildUnifiedSplineRoad, buildUnifiedSplineRail, spawnUnifiedTransitVehicle } from '../../transport/spline/civTransitBridge.js';
import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';

/**
 * Available tactical skirmish map presets.
 * @type {ReadonlyArray<{ id: string, name: string, desc: string }>}
 */
export const CIV_SKIRMISH_PRESETS = Object.freeze([
  Object.freeze({
    id: 'continental_divide',
    name: 'Continental Divide',
    desc: 'Two major landmasses separated by a central sea channel with starting shipyard & transport ship.',
  }),
  Object.freeze({
    id: 'archipelago_straits',
    name: 'Archipelago Straits',
    desc: 'Island bases across navigable straits with naval & coastal start (shipyard, transport, galley).',
  }),
  Object.freeze({
    id: 'highland_crossroads',
    name: 'Highland Crossroads',
    desc: 'Central resource-rich plateau with pre-seeded Layer 2 spline road spine, barracks & archery range.',
  }),
  Object.freeze({
    id: 'mass_war_arena',
    name: '500v500 Mass War Arena',
    desc: 'Open battlefield preset launching immediate 500 vs 500 combined-arms warfare.',
  }),
  Object.freeze({
    id: 'two_v_two_alliance',
    name: '2v2 Coalition Skirmish',
    desc: '4 factions in 2v2 teams (Blue + Green vs Red + Amber) with starter spline transit, chariots, and allied trade.',
  }),
  Object.freeze({
    id: 'four_kingdoms_ffa',
    name: 'Four Kingdoms FFA',
    desc: '4-faction Free-for-All (Blue, Red, Green, Amber) with starter spline transit networks and armies.',
  }),
]);

const PRESET_BY_ID = Object.freeze(
  Object.fromEntries(CIV_SKIRMISH_PRESETS.map((p) => [p.id, p])),
);

/**
 * Ensure `state.map` (or `state.grid`) has a valid `width`, `height`, and `tiles` array.
 * @param {object} state
 * @returns {{ width: number, height: number, tiles: object[] }}
 */
function ensureMapGrid(state) {
  let map = state.map || state.grid;
  const width = Number.isInteger(map?.width) && map.width >= 16 ? map.width : 96;
  const height = Number.isInteger(map?.height) && map.height >= 16 ? map.height : 96;

  if (!map || typeof map !== 'object') {
    map = { width, height, tiles: [] };
  } else {
    map.width = width;
    map.height = height;
  }

  const total = width * height;
  if (!Array.isArray(map.tiles) || map.tiles.length !== total) {
    map.tiles = new Array(total);
    for (let i = 0; i < total; i++) {
      map.tiles[i] = { terrain: 'grass', height: 0, rail: 0, road: 0, building: null, owner: null, isWater: false };
    }
  }

  state.map = map;
  if (state.grid && state.grid !== map) {
    state.grid = map;
  }
  return map;
}

/**
 * Set a tile's terrain and height cleanly.
 * @param {object} map
 * @param {number} x
 * @param {number} y
 * @param {string} terrain
 * @param {number} height
 */
function setTile(map, x, y, terrain, height = 0) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
  const t = map.tiles[y * map.width + x];
  if (!t) return;
  t.terrain = terrain;
  t.height = height;
  t.isWater = terrain === 'water';
  t.rail = 0;
  t.road = 0;
  t.building = null;
}

/**
 * Stamp a circular landmass/plateau onto `map`.
 * @param {object} map
 * @param {number} cx
 * @param {number} cy
 * @param {number} radius
 * @param {string} terrain
 * @param {number} height
 */
function paintCircle(map, cx, cy, radius, terrain, height = 0) {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(map.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(map.height - 1, Math.ceil(cy + radius));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        setTile(map, x, y, terrain, height);
      }
    }
  }
}

/**
 * Clamp coordinate inside map bounds with margin.
 * @param {number} v
 * @param {number} limit
 * @param {number} [margin=2]
 * @returns {number}
 */
function clampBound(v, limit, margin = 2) {
  return Math.max(margin, Math.min(limit - 1 - margin, Math.round(v)));
}

/**
 * Spawn a resource node in `state.civResources`.
 * @param {object} state
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {number} [amount=300]
 */
function addResource(state, type, x, y, amount = 300) {
  state.civResources.push({
    id: allocCivId(state),
    type,
    x,
    y,
    amount,
    maxAmount: amount,
  });
}

/**
 * Reset Civ+RTS state containers and seed 2 warring factions.
 * @param {object} state
 * @param {{ x: number, y: number }} blueCap
 * @param {{ x: number, y: number }} redCap
 * @param {number} [eraIndex=3]
 */
function resetFactions(state, blueCap, redCap, eraIndex = 3) {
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

  const era = CIV_ERAS[eraIndex] || CIV_ERAS[0];
  const stockpile = () => ({
    wood: 350,
    food: 300,
    stone: 200,
    gold: 180,
    iron: 100,
    oil: 0,
    science: 60,
    compute: 0,
  });

  state.civFactions.push(
    {
      id: 1,
      name: 'Blue Vanguard',
      color: '#2563eb',
      isPlayer: true,
      eraIndex: era.index ?? eraIndex,
      eraId: era.id ?? 'medieval_feudal',
      stockpile: stockpile(),
      unlockedTechs: [],
      activeResearch: null,
      popCap: 0,
      capitalX: blueCap.x,
      capitalY: blueCap.y,
    },
    {
      id: 2,
      name: 'Red Armada',
      color: '#dc2626',
      isPlayer: false,
      eraIndex: era.index ?? eraIndex,
      eraId: era.id ?? 'medieval_feudal',
      stockpile: stockpile(),
      unlockedTechs: [],
      activeResearch: null,
      popCap: 0,
      capitalX: redCap.x,
      capitalY: redCap.y,
    },
  );
}

/**
 * Seed a settlement core (Civic Center, 2 Mud Huts, 5 Villagers, and local wood/food/stone).
 * @param {object} state
 * @param {number} factionId
 * @param {{ x: number, y: number }} base
 * @param {number} inwardSign +1 if inland is east, -1 if inland is west
 */
function seedSettlementBase(state, factionId, base, inwardSign) {
  const map = state.map;
  placeCivBuilding(state, { factionId, typeId: 'civic_center', x: base.x, y: base.y, completed: true });
  const h1 = placeCivBuilding(state, {
    factionId,
    typeId: 'mud_hut',
    x: clampBound(base.x + inwardSign * 4, map.width, 2),
    y: clampBound(base.y - 2, map.height, 2),
    completed: true,
  });
  const h2 = placeCivBuilding(state, {
    factionId,
    typeId: 'mud_hut',
    x: clampBound(base.x + inwardSign * 4, map.width, 2),
    y: clampBound(base.y + 3, map.height, 2),
    completed: true,
  });

  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    spawnCivUnit(state, {
      factionId,
      typeId: 'villager',
      x: base.x + 1.5 + Math.cos(angle) * 2.4,
      y: base.y + 1.5 + Math.sin(angle) * 2.4,
      homeBuildingId: i % 2 === 0 ? h1.id : h2.id,
    });
  }

  addResource(state, 'wood', clampBound(base.x + inwardSign * 6, map.width), clampBound(base.y - 5, map.height), 350);
  addResource(state, 'wood', clampBound(base.x + inwardSign * 7, map.width), clampBound(base.y + 5, map.height), 350);
  addResource(state, 'food', clampBound(base.x + inwardSign * 5, map.width), clampBound(base.y + 6, map.height), 280);
  addResource(state, 'stone', clampBound(base.x + inwardSign * 8, map.width), clampBound(base.y, map.height), 400);
}

/**
 * Apply one of the 4 tactical skirmish map presets (`continental_divide`,
 * `archipelago_straits`, `highland_crossroads`, `mass_war_arena`).
 *
 * @param {object} state
 * @param {string} presetId
 * @returns {object}
 */

function seedFourKingdomsPreset(state, map, presetId, preset) {
  const w = map.width;
  const h = map.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      setTile(map, x, y, 'grass', 0);
    }
  }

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

  const eraIndex = 3;
  const era = CIV_ERAS[eraIndex] || CIV_ERAS[0];
  const makeStockpile = () => ({
    wood: 400,
    food: 350,
    stone: 260,
    gold: 220,
    iron: 140,
    oil: 0,
    science: 80,
    compute: 0,
  });

  const qx1 = clampBound(Math.floor(w * 0.2), w, 8);
  const qx2 = clampBound(Math.floor(w * 0.8), w, 8);
  const qy1 = clampBound(Math.floor(h * 0.2), h, 8);
  const qy2 = clampBound(Math.floor(h * 0.8), h, 8);

  const specs = [
    { id: 1, name: 'Blue Vanguard', color: '#2563eb', isPlayer: true, base: { x: qx1, y: qy1 }, inwardX: 1, inwardY: 1 },
    { id: 2, name: 'Red Armada', color: '#dc2626', isPlayer: false, base: { x: qx2, y: qy1 }, inwardX: -1, inwardY: 1 },
    { id: 3, name: 'Green League', color: '#10b981', isPlayer: false, base: { x: qx1, y: qy2 }, inwardX: 1, inwardY: -1 },
    { id: 4, name: 'Amber Pact', color: '#f59e0b', isPlayer: false, base: { x: qx2, y: qy2 }, inwardX: -1, inwardY: -1 },
  ];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    state.civFactions.push({
      id: sp.id,
      name: sp.name,
      color: sp.color,
      isPlayer: sp.isPlayer,
      eraIndex: era.index ?? eraIndex,
      eraId: era.id ?? 'medieval_feudal',
      stockpile: makeStockpile(),
      unlockedTechs: [],
      activeResearch: null,
      popCap: 0,
      capitalX: sp.base.x,
      capitalY: sp.base.y,
    });

    seedSettlementBase(state, sp.id, sp.base, sp.inwardX);
    placeCivBuilding(state, {
      factionId: sp.id,
      typeId: 'barracks',
      x: clampBound(sp.base.x + sp.inwardX * 5, w, 2),
      y: clampBound(sp.base.y + sp.inwardY * 4, h, 2),
      completed: true,
    });
    placeCivBuilding(state, {
      factionId: sp.id,
      typeId: 'chariot_stable',
      x: clampBound(sp.base.x + sp.inwardX * 2, w, 2),
      y: clampBound(sp.base.y + sp.inwardY * 5, h, 2),
      completed: true,
    });

    for (let c = 0; c < 2; c++) {
      spawnCivUnit(state, {
        factionId: sp.id,
        typeId: 'war_chariot',
        x: sp.base.x + sp.inwardX * (3 + c * 2),
        y: sp.base.y + sp.inwardY * 2,
      });
    }
    for (let m = 0; m < 3; m++) {
      spawnCivUnit(state, {
        factionId: sp.id,
        typeId: 'clubman',
        x: sp.base.x + sp.inwardX * (4 + m),
        y: sp.base.y + sp.inwardY * 3,
      });
    }
    for (let r = 0; r < 2; r++) {
      spawnCivUnit(state, {
        factionId: sp.id,
        typeId: 'archer',
        x: sp.base.x + sp.inwardX * (2 + r * 2),
        y: sp.base.y + sp.inwardY * 4,
      });
    }

    const roadRes = buildUnifiedSplineRoad(
      state,
      [
        { x: sp.base.x - 4, y: sp.base.y + sp.inwardY * 3 },
        { x: sp.base.x + 1, y: sp.base.y + sp.inwardY * 2 },
        { x: sp.base.x + 6, y: sp.base.y + sp.inwardY * 3 },
      ],
      { snapDist: 0.6 },
    );
    if (roadRes.ok && roadRes.nodeIds.length >= 2) {
      spawnUnifiedTransitVehicle(state, {
        vehicleType: 'bus',
        factionId: sp.id,
        startNodeId: roadRes.nodeIds[0],
        destNodeId: roadRes.nodeIds[roadRes.nodeIds.length - 1],
      });
    }

    const railRes = buildUnifiedSplineRail(
      state,
      [
        { x: sp.base.x - 5, y: sp.base.y - sp.inwardY * 3 },
        { x: sp.base.x + 1, y: sp.base.y - sp.inwardY * 3 },
        { x: sp.base.x + 7, y: sp.base.y - sp.inwardY * 3 },
      ],
      { snapDist: 0.6 },
    );
    if (railRes.ok && railRes.nodeIds.length >= 2) {
      spawnUnifiedTransitVehicle(state, {
        vehicleType: 'train',
        factionId: sp.id,
        startNodeId: railRes.nodeIds[0],
        destNodeId: railRes.nodeIds[railRes.nodeIds.length - 1],
      });
    }
  }

  initCivDiplomacy(state, { defaultState: 'war' });
  state.civRts.lockedDiplomacy = false;

  if (presetId === 'two_v_two_alliance') {
    setDiplomacyState(state, 1, 3, 'alliance', { bypassLock: true });
    setDiplomacyState(state, 2, 4, 'alliance', { bypassLock: true });
    toggleTradePact(state, 1, 3, true);
    toggleTradePact(state, 2, 4, true);
    setDiplomacyState(state, 1, 2, 'war', { bypassLock: true });
    setDiplomacyState(state, 1, 4, 'war', { bypassLock: true });
    setDiplomacyState(state, 3, 2, 'war', { bypassLock: true });
    setDiplomacyState(state, 3, 4, 'war', { bypassLock: true });
  } else {
    const ids = [1, 2, 3, 4];
    for (let a = 0; a < ids.length; a++) {
      for (let b = a + 1; b < ids.length; b++) {
        setDiplomacyState(state, ids[a], ids[b], 'war', { bypassLock: true });
      }
    }
  }
  state.civRts.lockedDiplomacy = true;

  for (let i = 0; i < specs.length; i++) {
    computeFactionPopStats(state, specs[i].id);
  }
  rebuildCivTerritory(state);
  state.civTerritoryDirty = true;
  state.civStats = {
    transitBoardings: 0,
    transitDeliveries: 0,
    transitCommerceGold: 0,
    transitCargoDelivered: 0,
    resourcesGathered: 0,
    unitsTrained: 0,
    battlesWon: 0,
  };

  return {
    ok: true,
    presetId,
    presetName: preset.name,
    factionCount: state.civFactions.length,
    buildingCount: state.civBuildings.length,
    unitCount: state.civUnits.length,
    resourceCount: state.civResources.length,
    splineSegmentCount: state.splineNet?.segments?.length || 0,
  };
}

export function applyCivSkirmishPreset(state, presetId) {
  if (!state || typeof state !== 'object') {
    return { ok: false, reason: 'invalid_state' };
  }
  const preset = PRESET_BY_ID[presetId];
  if (!preset) {
    return { ok: false, reason: 'unknown_preset' };
  }

  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  state.settings.civRtsMode = true;

  if (!state.civRts || typeof state.civRts !== 'object' || Array.isArray(state.civRts)) {
    state.civRts = {};
  }
  if (!state.civRts.wonderTimers || typeof state.civRts.wonderTimers !== 'object') {
    state.civRts.wonderTimers = {};
  }
  state.civRts.activeSkirmishPreset = presetId;
  state.civRts.activePreset = presetId;
  state.civRts.territoryDirty = true;

  const map = ensureMapGrid(state);
  const w = map.width;
  const h = map.height;
  const midX = Math.floor(w * 0.5);
  const midY = Math.floor(h * 0.5);

  if (presetId === 'mass_war_arena') {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        setTile(map, x, y, 'grass', 0);
      }
    }
    state.splineNet = null;
    initSplineNet(state);
    const warRes = createMassBattleScenario(state);
    return {
      ok: true,
      presetId,
      presetName: preset.name,
      ...warRes,
    };
  }

  state.splineNet = null;
  initSplineNet(state);
  state.civRts.lockedDiplomacy = false;

  if (presetId === 'two_v_two_alliance' || presetId === 'four_kingdoms_ffa') {
    return seedFourKingdomsPreset(state, map, presetId, preset);
  }

  if (presetId === 'continental_divide') {
    const channelHalf = Math.max(4, Math.floor(w * 0.08));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inChannel = Math.abs(x - midX) <= channelHalf;
        setTile(map, x, y, inChannel ? 'water' : 'grass', 0);
      }
    }

    const westCoastX = Math.max(6, midX - channelHalf - 8);
    const eastCoastX = Math.min(w - 9, midX + channelHalf + 5);
    const blueBase = { x: westCoastX, y: midY - 1 };
    const redBase = { x: eastCoastX, y: midY - 1 };

    resetFactions(state, blueBase, redBase, 3);
    seedSettlementBase(state, 1, blueBase, -1);
    seedSettlementBase(state, 2, redBase, 1);

    // Coastal shipyards + starting transport ships in the sea channel
    placeCivBuilding(state, {
      factionId: 1,
      typeId: 'shipyard',
      x: clampBound(midX - channelHalf - 3, w, 1),
      y: clampBound(midY + 3, h, 1),
      completed: true,
    });
    spawnCivUnit(state, {
      factionId: 1,
      typeId: 'transport_ship',
      x: midX - Math.max(2, channelHalf - 2),
      y: midY + 2,
    });

    placeCivBuilding(state, {
      factionId: 2,
      typeId: 'shipyard',
      x: clampBound(midX + channelHalf + 1, w, 1),
      y: clampBound(midY + 3, h, 1),
      completed: true,
    });
    spawnCivUnit(state, {
      factionId: 2,
      typeId: 'transport_ship',
      x: midX + Math.max(2, channelHalf - 2),
      y: midY + 2,
    });
  } else if (presetId === 'archipelago_straits') {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        setTile(map, x, y, 'water', 0);
      }
    }

    const islandR = Math.max(9, Math.floor(Math.min(w, h) * 0.14));
    const westIx = Math.max(islandR + 3, Math.floor(w * 0.23));
    const eastIx = Math.min(w - islandR - 4, Math.floor(w * 0.77));

    paintCircle(map, westIx, midY, islandR, 'grass', 0);
    paintCircle(map, eastIx, midY, islandR, 'grass', 0);
    paintCircle(map, midX, Math.max(islandR + 2, Math.floor(h * 0.25)), Math.max(6, Math.floor(islandR * 0.65)), 'grass', 0);
    paintCircle(map, midX, Math.min(h - islandR - 3, Math.floor(h * 0.75)), Math.max(6, Math.floor(islandR * 0.65)), 'grass', 0);

    const blueBase = { x: westIx - 2, y: midY - 1 };
    const redBase = { x: eastIx - 1, y: midY - 1 };

    resetFactions(state, blueBase, redBase, 3);
    seedSettlementBase(state, 1, blueBase, -1);
    seedSettlementBase(state, 2, redBase, 1);

    // Coastal shipyards + transport_ship + galley for each island empire
    placeCivBuilding(state, {
      factionId: 1,
      typeId: 'shipyard',
      x: clampBound(westIx + islandR - 3, w, 1),
      y: clampBound(midY + 2, h, 1),
      completed: true,
    });
    spawnCivUnit(state, { factionId: 1, typeId: 'transport_ship', x: westIx + islandR + 2, y: midY - 1 });
    spawnCivUnit(state, { factionId: 1, typeId: 'galley', x: westIx + islandR + 3, y: midY + 3 });

    placeCivBuilding(state, {
      factionId: 2,
      typeId: 'shipyard',
      x: clampBound(eastIx - islandR + 1, w, 1),
      y: clampBound(midY + 2, h, 1),
      completed: true,
    });
    spawnCivUnit(state, { factionId: 2, typeId: 'transport_ship', x: eastIx - islandR - 2, y: midY - 1 });
    spawnCivUnit(state, { factionId: 2, typeId: 'galley', x: eastIx - islandR - 3, y: midY + 3 });

    // Contested gold & stone on northern & southern central islands
    addResource(state, 'gold', midX, Math.floor(h * 0.25), 600);
    addResource(state, 'stone', midX + 2, Math.floor(h * 0.25) + 1, 500);
    addResource(state, 'gold', midX, Math.floor(h * 0.75), 600);
    addResource(state, 'wood', midX - 2, Math.floor(h * 0.75) - 1, 400);
  } else if (presetId === 'highland_crossroads') {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        setTile(map, x, y, 'grass', 0);
      }
    }

    // Raised central resource-rich plateau
    const plateauR = Math.max(8, Math.floor(Math.min(w, h) * 0.16));
    paintCircle(map, midX, midY, plateauR, 'grass', 2);

    const westX = Math.max(8, Math.floor(w * 0.2));
    const eastX = Math.min(w - 11, Math.floor(w * 0.8));
    const blueBase = { x: westX, y: midY - 1 };
    const redBase = { x: eastX, y: midY - 1 };

    resetFactions(state, blueBase, redBase, 3);
    seedSettlementBase(state, 1, blueBase, -1);
    seedSettlementBase(state, 2, redBase, 1);

    // Barracks + Archery Range + starting infantry/archers for both sides
    placeCivBuilding(state, { factionId: 1, typeId: 'barracks', x: blueBase.x + 5, y: blueBase.y - 3, completed: true });
    placeCivBuilding(state, { factionId: 1, typeId: 'archery_range', x: blueBase.x + 5, y: blueBase.y + 3, completed: true });
    placeCivBuilding(state, { factionId: 2, typeId: 'barracks', x: redBase.x - 7, y: redBase.y - 3, completed: true });
    placeCivBuilding(state, { factionId: 2, typeId: 'archery_range', x: redBase.x - 7, y: redBase.y + 3, completed: true });

    for (let i = 0; i < 3; i++) {
      spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: blueBase.x + 9, y: midY - 2 + i * 2 });
      spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: blueBase.x + 7, y: midY - 2 + i * 2 });
      spawnCivUnit(state, { factionId: 2, typeId: 'clubman', x: redBase.x - 8, y: midY - 2 + i * 2 });
      spawnCivUnit(state, { factionId: 2, typeId: 'archer', x: redBase.x - 6, y: midY - 2 + i * 2 });
    }

    // Rich plateau resources
    addResource(state, 'gold', midX - 3, midY - 2, 650);
    addResource(state, 'gold', midX + 3, midY + 2, 650);
    addResource(state, 'stone', midX, midY - 4, 550);
    addResource(state, 'iron', midX, midY + 4, 550);
    addResource(state, 'wood', midX - 5, midY + 3, 400);
    addResource(state, 'food', midX + 5, midY - 3, 350);

    // Pre-seeded Layer 2 spline road spine crossing the highland plateau
    buildSplineChain(
      state,
      [
        { x: blueBase.x + 4, y: midY, z: 0 },
        { x: midX - plateauR * 0.7, y: midY - 2, z: 0 },
        { x: midX, y: midY, z: 0 },
        { x: midX + plateauR * 0.7, y: midY + 2, z: 0 },
        { x: redBase.x - 2, y: midY, z: 0 },
      ],
      { kind: 'road', lanes: 2, speedLimit: 0.16 },
    );
    buildSplineChain(
      state,
      [
        { x: midX, y: Math.max(6, midY - plateauR - 8), z: 0 },
        { x: midX, y: midY, z: 0 },
        { x: midX, y: Math.min(h - 7, midY + plateauR + 8), z: 0 },
      ],
      { kind: 'road', lanes: 2, speedLimit: 0.16 },
    );
  }

  initCivDiplomacy(state, { defaultState: 'war' });
  setDiplomacyState(state, 1, 2, 'war');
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
    presetId,
    presetName: preset.name,
    factionCount: state.civFactions.length,
    buildingCount: state.civBuildings.length,
    unitCount: state.civUnits.length,
    resourceCount: state.civResources.length,
    splineSegmentCount: state.splineNet?.segments?.length || 0,
  };
}
