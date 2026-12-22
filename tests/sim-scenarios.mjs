/**
 * Extra sim scenarios for sim-digest.mjs and sim-bench.mjs, built here in test code (nothing in js/ knows them).
 * Importing this file also raises the unit cap in this process only: a Bun loader plugin rewrites
 * MAX_SIM_CITIZENS in civUnits.js as it is loaded, so js/ on disk is untouched. Always load the sim
 * through `startScenario`, so the plugin is in place first.
 *
 * Each scenario: { ticks, setup(api) -> drive(tick)?, observe(api, counts, prev), min: {count: atLeast} }.
 * Counts prove the scenario reaches what it claims; observers only read the state.
 */
import fs from 'node:fs';
import path from 'node:path';

const CAP = 10000;
Bun.plugin({
  name: 'raise-unit-cap',
  setup(build) {
    build.onLoad({ filter: /(?:[\\/]simulation[\\/]civ[\\/]units[\\/]civUnits\.js|[\\/]simulation[\\/]civUnits\.js)$/ }, (args) => {
      const src = fs.readFileSync(args.path, 'utf8');
      const out = src.replace(/(export const MAX_SIM_CITIZENS = )\d+;/, (_, head) => head + CAP + ';');
      if (out === src) throw new Error('unit cap override: MAX_SIM_CITIZENS not found in ' + args.path);
      return { contents: out, loader: 'js' };
    });
  },
});

export const alive = (u) => !!u && u.action !== 'dead' && u.hp > 0;
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

// Earlier places of the modules below: sim-digest.mjs also loads old js/ trees.
const MOVED_FROM = {"simulation/core/game.js":["simulation/game.js"],"simulation/civ/units/civUnits.js":["simulation/civUnits.js"],"simulation/civ/ai/civDiplomacy.js":["simulation/civDiplomacy.js"],"simulation/civ/combat/civNaval.js":["simulation/civNaval.js"],"simulation/civ/units/civPathfinder.js":["simulation/civPathfinder.js"]};
async function loadSim(jsDir) {
  const load = (f) => import([f, ...(MOVED_FROM[f] ?? [])].map((p) => path.join(jsDir, p)).find(fs.existsSync));
  const [game, units, diplo, naval, path_] = await Promise.all(['simulation/core/game.js', 'simulation/civ/units/civUnits.js',
    'simulation/civ/ai/civDiplomacy.js', 'simulation/civ/combat/civNaval.js', 'simulation/civ/units/civPathfinder.js'].map(load));
  return { ...units, ...diplo, ...naval, ...path_, Game: game.Game };
}

/** A game running `id` (one of SCENARIOS, else a Battle Lab id), plus the per-tick driver and observer. */
export async function startScenario(jsDir, id) {
  const sim = await loadSim(jsDir);
  const game = sim.Game.create({ scenario: 'human_history_10k', seed: 1 });
  const def = SCENARIOS[id];
  if (!def) {
    const r = game.civSpawnBattleLab({ id });
    if (!r.ok) throw new Error(id + ': ' + r.reason);
    return { game, def: null, counts: {}, step: () => game.step() };
  }
  const api = makeApi(sim, game.state);
  const drive = def.setup(api);
  const counts = Object.fromEntries(Object.keys(def.min).map((k) => [k, 0]));
  const prev = {};
  def.observe(api, counts, prev);
  return {
    game, def, counts,
    step(watch = true) {
      drive?.(game.state.tick);
      game.step();
      if (watch) def.observe(api, counts, prev);
    },
  };
}

/** Flat grass map, no civ objects, the given factions all at war with each other. */
function makeApi(sim, state) {
  const map = state.map;
  for (const t of map.tiles) {
    Object.assign(t, { terrain: 'grass', height: 0, isWater: false, trees: 0, wilderness: false, rail: 0, road: 0, building: null, owner: null });
    if ('deposit' in t) t.deposit = null;
  }
  state.civTrees = {};
  state._simArena = true; // synthetic arena: pathfinding keeps its historical warm-cache behaviour for the digests
  state.settings.civRtsMode = true;
  Object.assign(state, {
    civFactions: [], civBuildings: [], civUnits: [], civResources: [], civProjectiles: [], civFloatingEvents: [],
    civSelectedUnitIds: [], civGame: [], civGameSeeded: true, civVictory: null, civDiplomacy: {},
  });
  state.civRts = { wonderTimers: {} };
  sim.initCivState(state);
  const api = {
    sim, state, width: map.width, height: map.height,
    factions(n, stock = 0) {
      for (let id = 1; id <= n; id++) {
        state.civFactions.push({
          id, name: 'F' + id, color: '#888888', isPlayer: true, eraIndex: 8, unlockedTechs: [], activeResearch: null, popCap: 0,
          stockpile: { wood: stock, food: stock, stone: stock, gold: stock, iron: stock, oil: stock, science: 0, compute: 0 },
          capitalX: 56, capitalY: 56,
        });
      }
      sim.initCivDiplomacy(state, { defaultState: 'war' });
      for (let a = 1; a <= n; a++) for (let b = a + 1; b <= n; b++) sim.setDiplomacyState(state, a, b, 'war');
    },
    water(x0, x1, y0 = 0, y1 = map.height) {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) Object.assign(map.tiles[y * map.width + x], { terrain: 'water', isWater: true });
      sim.invalidateCivPathCache(state);
    },
    unit(factionId, typeId, x, y, extra) {
      const u = sim.spawnCivUnit(state, { factionId, typeId, x, y });
      if (!u) throw new Error('spawn refused: ' + typeId);
      return extra ? Object.assign(u, extra) : u;
    },
    building(factionId, typeId, x, y, completed = true, extra) {
      const b = sim.placeCivBuilding(state, { factionId, typeId, x, y, completed });
      return extra ? Object.assign(b, extra) : b;
    },
    /** `n` units in columns of `cols`, types cycled, front rank at x, ranks going away from `dir`. */
    block(factionId, types, n, x, y, cols, pitch, dir) {
      const ids = [];
      for (let i = 0; i < n; i++) ids.push(api.unit(factionId, types[i % types.length], x - dir * Math.floor(i / cols) * pitch, y + (i % cols) * pitch).id);
      return ids;
    },
    order(ids, order) { return ids.length ? sim.issueUnitOrder(state, ids, order) : 0; },
    /** Every `every` ticks: idle fighters of a faction attack-move to (x, y). */
    rally(tick, every, factionId, x, y) {
      if (tick % every) return;
      api.order(state.civUnits.filter((u) => alive(u) && u.factionId === factionId && u.action === 'idle' && u.role !== 'civilian').map((u) => u.id),
        { type: 'attack_move', x, y });
    },
  };
  return api;
}

function countDeaths(state, counts, prev) {
  const now = new Set(state.civUnits.filter(alive).map((u) => u.id));
  for (const id of prev.alive || []) if (!now.has(id)) counts.deaths++;
  prev.alive = now;
}

function countBuildings(state, counts, prev) {
  const was = prev.buildings || new Map(), now = new Map();
  for (const b of state.civBuildings) {
    const o = was.get(b.id);
    if (o && o.factionId !== b.factionId) counts.captures++;
    if (o && !o.completed && b.completed) counts.completions++;
    now.set(b.id, { factionId: b.factionId, completed: b.completed });
  }
  for (const id of was.keys()) if (!now.has(id)) counts.destroyed++;
  prev.buildings = now;
}

const HOSTILE = (sim, state, a, b) => a.factionId !== b.factionId && sim.areFactionsHostile(state, a.factionId, b.factionId);

/* ------------------------------------------------------------------ scenarios */

/** About 2,000 v 2,000, mixed melee/ranged/siege, far past the live game's cap. */
const large = {
  ticks: 150,
  setup(api) {
    api.factions(2);
    const types = ['clubman', 'spearman', 'clubman', 'archer', 'spearman', 'musketeer', 'clubman', 'chieftain', 'shaman', 'knight', 'field_cannon'];
    const a = api.block(1, types, 2000, 54.5, 6, 100, 1, 1);
    const b = api.block(2, types, 2000, 57.5, 6.5, 100, 1, -1);
    for (const u of api.state.civUnits) u.hp = Math.min(u.hp, 10); // frail, so a short run sees many deaths
    api.order(a, { type: 'attack_move', x: 76, y: 56 });
    api.order(b, { type: 'attack_move', x: 36, y: 56 });
  },
  observe({ state }, counts, prev) {
    if (!prev.alive) counts.spawned = state.civUnits.length;
    countDeaths(state, counts, prev);
  },
  min: { spawned: 4000, deaths: 200 },
};

const FOOTPRINTS = ['mud_hut', 'timber_house', 'barracks', 'military_airfield', 'civic_center', 'castle', 'market', 'stone_wall',
  'wall_gate', 'palisade_wall', 'palisade_gate', 'gatehouse', 'watchtower', 'research_hall', 'mud_hut', 'storage_pit'];

/** ~200 buildings of 1x1 to 4x4, raiders inside each other's town and armies in the avenue between: destroyed, captured, finished and garrisoned during the run. */
const buildings = {
  ticks: 360,
  setup(api) {
    const { state } = api;
    api.factions(2, 100);
    state.settings.dayCycleTicks = 240; // night from about tick 140 to 225: villagers go into their huts
    let n = 0;
    // Two towns of 4 x 25 buildings, one per 6x4 cell, with an avenue between; every third weak, every fifth unfinished.
    const townX = [20, 26, 32, 38, 68, 74, 80, 86];
    for (let col = 0; col < 8; col++) {
      for (let row = 0; row < 25; row++, n++) {
        const typeId = FOOTPRINTS[(n * 7) % FOOTPRINTS.length];
        const b = api.building(1 + (col >= 4), typeId, townX[col], 6 + row * 4, n % 5 !== 2);
        if (n % 3 === 0 || typeId === 'civic_center') b.hp = Math.min(b.hp, 30);
      }
    }
    const sites = state.civBuildings.filter((b) => !b.completed);
    const types = ['clubman', 'archer', 'spearman', 'field_cannon', 'knight', 'battering_ram', 'musketeer'];
    const a = api.block(1, types, 300, 49, 8, 75, 1.3, 1);
    const b = api.block(2, types, 300, 63, 8.5, 75, 1.3, -1);
    // Raiders start in the lanes of the other town.
    for (const f of [1, 2]) {
      const lane = f === 1 ? [72.5, 78.5, 84.5] : [24.5, 30.5, 36.5];
      for (let i = 0; i < 60; i++) api.unit(f, ['battering_ram', 'clubman', 'field_cannon', 'musketeer'][i % 4], lane[i % 3], 8 + i * 1.6);
    }
    for (const f of [1, 2]) {
      const huts = state.civBuildings.filter((x) => x.factionId === f && x.completed && x.typeId === 'mud_hut');
      huts.slice(0, 12).forEach((h) => {
        for (let i = 0; i < 2; i++) {
          const v = api.unit(f, 'villager', h.x + 0.4 + i * 0.3, h.y + 1.4);
          api.sim.assignResidentToHut(state, v, h);
        }
      });
      const own = sites.filter((s) => s.factionId === f);
      own.slice(0, 15).forEach((s) => {
        const v = api.unit(f, 'villager', s.x - 0.6, s.y + s.h / 2);
        api.order([v.id], { type: 'build', buildingId: s.id });
        s.buildProgress = s.buildWork - 25;
      });
    }
    // Two villagers squeezed against the west wall of every building: separation pushes the inner one into it.
    for (const t of state.civBuildings) {
      for (const off of [0.05, 0.3]) api.unit(t.factionId, 'villager', t.x - off, t.y + t.h / 2);
    }
    api.order(a, { type: 'attack_move', x: 80, y: 56 });
    api.order(b, { type: 'attack_move', x: 32, y: 56 });
    const army = new Set([...a, ...b]);
    return (tick) => {
      api.rally(tick, 80, 1, 66, 56);
      api.rally(tick, 80, 2, 46, 56);
      if (tick % 60 !== 1) return;
      // Raiders go for the nearest enemy building.
      for (const u of state.civUnits) {
        if (!alive(u) || u.role === 'civilian' || army.has(u.id)) continue;
        let best = null, bestD = Infinity;
        for (const t of state.civBuildings) {
          if (t.factionId === u.factionId) continue;
          const d = d2(u, t);
          if (d < bestD) { bestD = d; best = t; }
        }
        if (best) api.order([u.id], { type: 'attack', buildingId: best.id });
      }
    };
  },
  observe({ state }, counts, prev) {
    if (!prev.alive) counts.buildings = state.civBuildings.length;
    countDeaths(state, counts, prev);
    countBuildings(state, counts, prev);
    counts.garrisoned = Math.max(counts.garrisoned, state.civUnits.filter((u) => u.insideBuildingId != null).length);
  },
  min: { buildings: 200, destroyed: 10, captures: 1, completions: 5, garrisoned: 10, deaths: 100 },
};

/** Two coasts and a sea: fleets, submarines with and without detectors, transports ferrying and sinking. */
const naval = {
  ticks: 340,
  setup(api) {
    const { state, sim } = api;
    api.factions(2);
    api.water(40, 70);
    const ships = ['galley', 'frigate', 'battleship', 'fire_ship', 'cannon_galleon', 'galley'];
    const fleet = [[], []], subs = [[], []], ferry = [[], []];
    for (const f of [1, 2]) {
      const k = f - 1, x = f === 1 ? 46.5 : 63.5, dir = f === 1 ? 1 : -1;
      for (let i = 0; i < 36; i++) fleet[k].push(api.unit(f, ships[i % ships.length], x - dir * (i % 2) * 2, 8 + i * 2.6).id);
      // There is no submarine entry in config/civ/civUnits.js; the stealth rules key on typeId alone.
      for (let i = 0; i < 10; i++) {
        const s = api.unit(f, 'galley', x + dir * 5, 12 + i * 9);
        s.typeId = 'submarine';
        subs[k].push(s.id);
      }
      api.unit(f, 'aircraft_carrier', x - dir * 4, 20);
      api.building(f, 'air_defense_turret', f === 1 ? 35 : 75, 70);
      api.building(f, 'civic_center', f === 1 ? 30 : 79, 30);
      for (let i = 0; i < 4; i++) {
        const t = api.unit(f, 'transport_ship', f === 1 ? 41.5 : 68.5, 40 + i * 9);
        const riders = [];
        for (let j = 0; j < 6; j++) riders.push(api.unit(f, j % 2 ? 'spearman' : 'archer', f === 1 ? 39.4 : 70.6, 39 + i * 9 + j * 0.4).id);
        for (const id of riders) if (!sim.embarkUnitIntoTransport(state, id, t.id).ok) throw new Error('embark failed');
        if (i === 3) t.hp = 20; // sinks with its passengers
        ferry[k].push({ id: t.id, riders });
      }
      for (let i = 0; i < 40; i++) api.unit(f, i % 3 === 0 ? 'musketeer' : i === 1 ? 'spy' : 'clubman', f === 1 ? 36 - (i % 4) : 73 + (i % 4), 36 + i);
    }
    return (tick) => {
      for (const k of [0, 1]) {
        const foeX = k === 0 ? 68 : 42;
        if (tick % 100 === 1) api.order(fleet[k], { type: 'attack_move', x: k === 0 ? 59 : 51, y: 56 });
        if (tick % 100 === 40) api.order(subs[k], { type: 'move', x: k === 0 ? 62 : 48, y: 30 + (tick % 200) / 4 });
        for (const t of ferry[k]) {
          if (tick === 5) api.order([t.id], { type: 'move', x: foeX, y: 56 });
          if (tick === 270) sim.disembarkTransport(state, t.id, k === 0 ? 72 : 38, 56);
          if (tick === 300) for (const id of t.riders) sim.embarkUnitIntoTransport(state, id, t.id);
        }
      }
    };
  },
  observe(api, counts, prev) {
    const { state, sim } = api;
    countDeaths(state, counts, prev);
    const subs = state.civUnits.filter((u) => alive(u) && u.typeId === 'submarine');
    const shown = prev.shown || new Map(), now = new Map();
    for (const s of subs) {
      const n = (s.revealedToFactions || []).length;
      if (n && shown.get(s.id) === 0) counts.reveals++;
      now.set(s.id, n);
      // A hostile ship in gun range that may not see it: the stealth check decides the target search.
      if (state.civUnits.some((o) => alive(o) && o.role === 'naval' && HOSTILE(sim, state, o, s) && d2(o, s) < 36 && sim.isUnitStealthedTo(s, o.factionId, state))) counts.stealthChecks++;
    }
    prev.shown = now;
    const aboard = new Set(state.civUnits.filter((u) => alive(u) && u.embarkedIn != null).map((u) => u.id));
    for (const id of prev.aboard || []) if (!aboard.has(id)) counts.disembarked++;
    counts.embarked = Math.max(counts.embarked, aboard.size);
    prev.aboard = aboard;
    for (const u of state.civUnits) if (u.typeId === 'transport_ship' && !alive(u) && !(prev.sunk ||= new Set()).has(u.id)) { prev.sunk.add(u.id); counts.transportsSunk++; }
  },
  min: { reveals: 3, stealthChecks: 50, embarked: 40, disembarked: 20, transportsSunk: 1, deaths: 20 },
};

/** Four factions gathering, training, building and trading while war turns to peace/alliance and back. */
const economy = {
  ticks: 600,
  setup(api) {
    const { state, sim } = api;
    api.factions(4, 400);
    const corners = [[8, 8], [80, 8], [8, 80], [80, 80]];
    const barracks = [], sites = [], carts = [], armies = [];
    corners.forEach(([x, y], k) => {
      const f = k + 1;
      api.building(f, 'civic_center', x + 8, y + 8);
      api.building(f, 'market', x + 8, y + 16);
      api.building(f, 'storage_pit', x + 2, y + 6);
      api.building(f, 'granary', x + 2, y + 12);
      api.building(f, 'lumber_camp', x + 14, y + 2);
      api.building(f, 'arcology', x + 20, y + 16); // population room for the training queues
      for (let i = 0; i < 6; i++) api.building(f, i % 2 ? 'timber_house' : 'mud_hut', x + i * 3, y + 20);
      barracks.push(api.building(f, 'barracks', x + 16, y + 10).id);
      sites.push(api.building(f, 'timber_house', x + 16, y + 16, false).id);
      ['wood', 'stone', 'food', 'gold'].forEach((type, r) => {
        for (let i = 0; i < 2; i++) state.civResources.push({ id: state.nextCivId++, type, x: x + r * 4 + i + 0.5, y: y + 0.5, amount: 60 + i * 200 });
      });
      const nodes = state.civResources.slice(-8);
      for (let i = 0; i < 20; i++) {
        const v = api.unit(f, 'villager', x + 4 + (i % 10) * 0.9, y + 3 + Math.floor(i / 10));
        api.order([v.id], i < 16 ? { type: 'gather', resourceId: nodes[i % 8].id } : { type: 'build', buildingId: sites[k] });
      }
      for (let i = 0; i < 3; i++) carts.push(api.unit(f, i === 2 ? 'bullock_cart' : 'trade_cart', x + 10 + i, y + 13).id);
      armies.push(api.block(f, ['clubman', 'spearman', 'archer'], 40, k % 2 ? 66 : 46, k < 2 ? 36 : 66, 10, 1.1, k % 2 ? -1 : 1));
    });
    const stance = (a, b, s) => sim.setDiplomacyState(state, a, b, s);
    // Start: 1+2 and 3+4 trade partners at war across, so armies fight over the middle from tick 0.
    stance(1, 2, 'alliance'); stance(3, 4, 'neutral'); sim.toggleTradePact(state, 3, 4, true);
    const schedule = {
      150: [[1, 3, 'neutral'], [1, 4, 'neutral'], [2, 3, 'neutral'], [2, 4, 'neutral']],
      300: [[1, 2, 'war'], [1, 3, 'alliance']],
      420: [[1, 3, 'war'], [2, 4, 'war'], [1, 4, 'war'], [2, 3, 'war'], [3, 4, 'war']],
    };
    return (tick) => {
      for (const [a, b, s] of schedule[tick] || []) stance(a, b, s);
      if (tick % 50 === 1) barracks.forEach((id, i) => sim.trainCivUnit(state, id, i % 2 ? 'spearman' : 'clubman'));
      if (tick % 90 === 0) armies.forEach((ids, k) => api.order(ids.filter((id) => state.civUnits.some((u) => u.id === id && u.action === 'idle')),
        { type: 'attack_move', x: k % 2 ? 46 : 66, y: tick % 180 ? 44 : 66 }));
    };
  },
  observe({ state, sim }, counts, prev) {
    const first = !prev.alive;
    countDeaths(state, counts, prev);
    countBuildings(state, counts, prev);
    const born = prev.born || (prev.born = new Set());
    for (const u of state.civUnits) if (!born.has(u.id)) { born.add(u.id); if (!first) counts.trained++; }
    const total = state.civFactions.reduce((n, f) => n + f.stockpile.wood + f.stockpile.stone + f.stockpile.food, 0);
    if (!first && total > prev.total) counts.deposits++;
    prev.total = total;
    counts.tradeGold = state.civUnits.reduce((n, u) => n + (u.tradeRoute?.goldEarned || 0), 0) || counts.tradeGold;
    const wars = [];
    for (let a = 1; a <= 4; a++) for (let b = a + 1; b <= 4; b++) wars.push(sim.areFactionsHostile(state, a, b));
    if (prev.wars) wars.forEach((w, i) => { if (w !== prev.wars[i]) counts[w ? 'warsDeclared' : 'peaces']++; });
    prev.wars = wars;
  },
  min: { trained: 10, completions: 3, deposits: 20, tradeGold: 100, warsDeclared: 4, peaces: 3, deaths: 20 },
};

/** Grid edge cases: exact cell borders (2.5, 4, 8), map edges, stacks, exact distance ties, focus fire, 3+ factions. */
const edges = {
  ticks: 240,
  setup(api) {
    const { width, height } = api;
    api.factions(4);
    const hold = { stance: 'stand_ground' };
    /** A shooter with four enemies at exactly the same distance, in different 2.5/4/8 cells. */
    const cross = (x, y, i) => {
      const f = 1 + (i % 4), type = ['archer', 'musketeer', 'spearman', 'clubman'][i % 4];
      const r = type === 'archer' || type === 'musketeer' ? 3 : type === 'spearman' ? 0.9375 : 0.625;
      api.unit(f, type, x, y, hold);
      [[r, 0], [-r, 0], [0, r], [0, -r]].forEach(([dx, dy], j) => api.unit(1 + ((f + (j % 3)) % 4), type, x + dx, y + dy, hold));
    };
    const wave = () => {
      let i = 0;
      for (const y of [24, 40, 56, 72]) for (const x of [20, 32, 40, 48, 60, 80]) cross(x, y, i++);
    };
    wave();
    // Map edges and corners, and units on borders of every cell size.
    let n = 0;
    for (const v of [0, 2.5, 4, 8, 10, 20, 40, 80, 100, 104, width - 8, width - 0.001]) {
      for (const [x, y] of [[v, 0], [v, height - 0.001], [0, v], [width - 0.001, v]]) api.unit(1 + (n++ % 4), n % 3 ? 'archer' : 'clubman', x, y);
    }
    // Stacks: identical positions, same and different factions.
    for (const [x, y] of [[90, 90], [8, 96], [96, 8], [56, 96], [0, 0]]) {
      for (let i = 0; i < 12; i++) api.unit(1 + (i % 4), i % 2 ? 'archer' : 'spearman', x, y);
    }
    // Three factions packed together around one point, with weak units that many target at once.
    for (let i = 0; i < 90; i++) {
      api.unit(1 + (i % 3), i % 4 === 0 ? 'musketeer' : 'clubman', 92 + (i % 10) * 0.8, 40 + Math.floor(i / 10) * 0.8, i % 5 === 0 ? { hp: 3 } : null);
    }
    return (tick) => { if (tick && tick % 60 === 0) wave(); };
  },
  observe({ state, sim }, counts, prev) {
    countDeaths(state, counts, prev);
    const live = state.civUnits.filter(alive);
    // Deaths of this tick with several hostiles close by, which search again after the victim is already dead.
    for (const u of state.civUnits) {
      if (u.action === 'dead' && u.deadTicks === 0 && live.filter((o) => d2(u, o) < 9 && HOSTILE(sim, state, o, u)).length >= 2) counts.crowdedDeaths++;
    }
    for (const u of live) {
      if ([2.5, 4, 8].some((c) => u.x % c === 0 || u.y % c === 0)) counts.onBorder++;
      if (u.x < 1 || u.y < 1 || u.x > state.map.width - 1 || u.y > state.map.height - 1) counts.atEdge++;
      let best = 25, n = 0, factions = null;
      for (const o of live) {
        const dd = d2(u, o);
        if (o === u || dd > 25) continue;
        if (dd === 0) counts.stacked++;
        if (!HOSTILE(sim, state, u, o)) continue;
        (factions ||= new Set()).add(o.factionId);
        if (dd < best) { best = dd; n = 1; } else if (dd === best) n++;
      }
      if (n > 1) counts.ties++;
      if (factions?.size >= 3) counts.threeWay++;
    }
  },
  min: { onBorder: 100, atEdge: 50, stacked: 20, ties: 50, threeWay: 100, crowdedDeaths: 30, deaths: 30 },
};

export const SCENARIOS = { large, buildings, naval, economy, edges };
