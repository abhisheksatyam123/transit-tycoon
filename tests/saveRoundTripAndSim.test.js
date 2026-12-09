import assert from 'node:assert/strict';
import { Game } from '../js/simulation/game.js';
import { flatGame as makeFlatGame } from './helpers.js';
import { connected, connectedNeighbours } from '../js/simulation/network.js';
import { buildSpiralRoundabout } from '../js/simulation/trafficPrefabs.js';

function cleanFlatGame(year = 2025, baseHeight = 1) {
  const g = makeFlatGame();
  g.state.company.money = 1e8;
  g.state.date.year = year;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = baseHeight;
    t.road = 0;
    t.rail = 0;
    t.tram = 0;
    t.building = null;
    t.owner = null;
    delete t.rshape;
    delete t.trees;
    delete t.roadType;
    delete t.roadLanes;
    delete t.lanes;
    delete t.highway;
    delete t.roadHighway;
    delete t.avenue;
    delete t.oneWay;
    delete t.trk;
    delete t.elec;
    delete t.bridgeDeck;
    delete t.playerBridge;
    delete t.bridgeRamp;
    delete t.overBridge;
    delete t.overBits;
    delete t.bridgeType;
    delete t.playerTunnel;
    delete t.tunnel;
    delete t.tunnelPortal;
    delete t.roundabout;
    delete t.roundaboutIsland;
    delete t.spiral;
    delete t.trafficControl;
    delete t.keepClear;
  }
  return g;
}

// =========================================================================
// (a) RCT curved 4-lane road bridge writes & restores both lanes and roadLanes
// =========================================================================
{
  const g = cleanFlatGame(2025, 1);
  const map = g.state.map;

  let cur = { x: 10, y: 18, dir: 1, elev: 1 };
  const history = [];
  const place = (piece, opts) => {
    const r = g.placeRctPiece(cur, piece, opts);
    assert.equal(r.ok, true, `RCT ${piece} failed: ${r.error}`);
    history.push(r.undoRecord);
    cur = r.nextCursor;
    return r;
  };

  // Ramp UP -> elevated straight -> curved 90° right_med (4-lane avenue) -> curved left_med (raw 6-lane)
  place('straight', { layer: 'road', slope: 1, roadType: 'avenue', bridgeType: 'auto' });
  place('straight', { layer: 'road', slope: 0, roadType: 'avenue', bridgeType: 'auto' });
  const curve4 = place('right_med', { layer: 'road', slope: 0, roadType: 'avenue', bridgeType: 'auto' });
  const curve6 = place('left_med', { layer: 'road', slope: 0, lanes: 6, highway: true, bridgeType: 'auto' });
  assert.equal(curve4.isBridge, true);
  assert.equal(curve6.isBridge, true);

  // Verify both lanes and roadLanes are written on the 4-lane curved bridge tiles
  const curve4SnapIdxs = history[2].snaps.map((s) => s.idx);
  const curve4Tiles = curve4SnapIdxs.map((idx) => map.tiles[idx]).filter((t) => t.rshape);
  assert.ok(curve4Tiles.length >= 4, 'Expected curved 4-lane bridge tiles with rshape');
  for (const t of curve4Tiles) {
    assert.equal(t.lanes, 4, 'Curved avenue bridge tile must set lanes=4');
    assert.equal(t.roadLanes, 4, 'Curved avenue bridge tile must set roadLanes=4');
    assert.equal(t.avenue, 1);
    assert.equal(t.bridgeDeck, 2);
  }

  // Verify raw opts.lanes also writes both lanes and roadLanes
  const curve6SnapIdxs = history[3].snaps.map((s) => s.idx);
  const curve6Tiles = curve6SnapIdxs.map((idx) => map.tiles[idx]).filter((t) => t.lanes === 6);
  assert.ok(curve6Tiles.length >= 4, 'Expected curved 6-lane bridge tiles');
  for (const t of curve6Tiles) {
    assert.equal(t.lanes, 6);
    assert.equal(t.roadLanes, 6);
    assert.equal(t.highway, 1);
  }

  // Undo all pieces and verify both lanes and roadLanes are cleanly restored
  const touchedIdxs = new Set(history.flatMap((h) => h.snaps.map((s) => s.idx)));
  while (history.length) {
    const u = g.undoRctPiece(history.pop());
    assert.equal(u.ok, true);
  }
  for (const idx of touchedIdxs) {
    const t = map.tiles[idx];
    assert.equal(t.road, 0);
    assert.equal(t.lanes, undefined, 'lanes must be restored to undefined on undo');
    assert.equal(t.roadLanes, undefined, 'roadLanes must be restored to undefined on undo');
    assert.equal(t.bridgeDeck, undefined);
    assert.equal(t.rshape, undefined);
  }
}

// =========================================================================
// (b) Grade-separated same-layer overpass: clean same-level connectivity,
//     no false cross-level connections
// =========================================================================
{
  const g = cleanFlatGame(2025, 1);
  const map = g.state.map;

  // Ground N-S road at x=20, y=14..22
  for (let y = 14; y <= 22; y++) g.tile(20, y).road = 5; // N|S

  // Elevated E-W road overpass crossing over (20, 18) at elev=2
  let cur = { x: 18, y: 18, dir: 1, elev: 1 };
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 1, roadType: 'avenue' }).nextCursor; // (18,18) ramp 1->2
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 0, roadType: 'avenue' }).nextCursor; // (19,18) deck 2
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 0, roadType: 'avenue' }).nextCursor; // (20,18) overpass
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 0, roadType: 'avenue' }).nextCursor; // (21,18) deck 2
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: -1, roadType: 'avenue' }).nextCursor; // (22,18) ramp 2->1

  const cross = g.tile(20, 18);
  assert.equal(cross.road, 5, 'Ground N-S road preserved under overpass');
  assert.equal(cross.overBridge, 'road');
  assert.equal(cross.overBits, 10, 'Elevated E-W road stored in overBits');
  assert.equal(cross.bridgeDeck, 2);

  // Valid same-level connections
  assert.equal(connected(map, 'road', 20, 17, 20, 18), true, 'Ground N -> center connected');
  assert.equal(connected(map, 'road', 20, 18, 20, 19), true, 'Ground center -> S connected');
  assert.equal(connected(map, 'road', 19, 18, 20, 18), true, 'Overpass W -> center connected');
  assert.equal(connected(map, 'road', 20, 18, 21, 18), true, 'Overpass center -> E connected');
  assert.equal(connectedNeighbours(map, 'road', 20, 18).length, 4);

  // Explicit elevLayer filtering separates ground and overpass cleanly
  assert.equal(connected(map, 'road', 20, 17, 20, 18, 'ground'), true);
  assert.equal(connected(map, 'road', 20, 17, 20, 18, 'elevated'), false);
  assert.equal(connected(map, 'road', 19, 18, 20, 18, 'elevated'), true);
  assert.equal(connected(map, 'road', 19, 18, 20, 18, 'ground'), false);
  const gNbs = connectedNeighbours(map, 'road', 20, 18, 'ground');
  const eNbs = connectedNeighbours(map, 'road', 20, 18, 'elevated');
  assert.deepEqual(gNbs.map((n) => [n.x, n.y]), [[20, 17], [20, 19]]);
  assert.deepEqual(eNbs.map((n) => [n.x, n.y]), [[21, 18], [19, 18]]);

  // Cross-level isolation: ground-only E/W tiles adjacent to an overpass MUST NOT connect to overBits
  const iso = g.tile(30, 18);
  iso.road = 5; // ground N|S
  iso.overBridge = 'road';
  iso.overBits = 10; // elevated E|W
  iso.bridgeDeck = 2;
  g.tile(30, 17).road = 5; // ground N neighbor
  g.tile(30, 19).road = 5; // ground S neighbor
  g.tile(29, 18).road = 10; // ground-only W neighbor (height=1, NO bridgeDeck/bridgeRamp/overBits)
  g.tile(31, 18).road = 10; // ground-only E neighbor (height=1, NO bridgeDeck/bridgeRamp/overBits)

  assert.equal(connected(map, 'road', 30, 17, 30, 18), true, 'Ground N still connects to ground N-S');
  assert.equal(connected(map, 'road', 30, 18, 30, 19), true, 'Ground S still connects to ground N-S');
  assert.equal(connected(map, 'road', 29, 18, 30, 18), false, 'Ground-only W must NOT connect to elevated overBits');
  assert.equal(connected(map, 'road', 30, 18, 29, 18), false, 'Elevated overBits must NOT connect to ground-only W');
  assert.equal(connected(map, 'road', 30, 18, 31, 18), false, 'Elevated overBits must NOT connect to ground-only E');
  assert.equal(connected(map, 'road', 31, 18, 30, 18), false, 'Ground-only E must NOT connect to elevated overBits');
  assert.deepEqual(
    connectedNeighbours(map, 'road', 30, 18).map((n) => [n.x, n.y]),
    [[30, 17], [30, 19]],
    'connectedNeighbours on overpass excludes ground-only E/W neighbors',
  );
  assert.equal(
    connectedNeighbours(map, 'road', 29, 18).some((n) => n.x === 30 && n.y === 18),
    false,
    'connectedNeighbours on ground-only W excludes elevated overpass center',
  );

  // Elevated-only flat deck (bridgeDeck=2, no ramp) to the North must NOT connect to ground-only N-S underpass
  g.tile(30, 17).bridgeDeck = 2;
  assert.equal(connected(map, 'road', 30, 17, 30, 18), false, 'Elevated N deck must NOT connect to ground N underpass');
  assert.equal(connected(map, 'road', 30, 18, 30, 17), false, 'Ground N underpass must NOT connect to elevated N deck');
}

// =========================================================================
// (c1) Game.deserialize(game.serialize()) round-trips RCT curved bridges,
//      overpasses, rail tunnels & water bridges, spiral roundabouts & keepClear
// =========================================================================
{
  const g = cleanFlatGame(2025, 1);

  // 1. Ground N-S road + RCT curved 4-lane bridge with ramp & same-layer overpass
  for (let y = 14; y <= 24; y++) g.tile(15, y).road = 5;
  let cur = { x: 13, y: 18, dir: 1, elev: 1 };
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 1, roadType: 'avenue', bridgeType: 'auto' }).nextCursor;
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 0, roadType: 'avenue', bridgeType: 'auto' }).nextCursor;
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: 0, roadType: 'avenue', bridgeType: 'auto' }).nextCursor; // overpass at (15,18)
  cur = g.placeRctPiece(cur, 'right_med', { layer: 'road', slope: 0, roadType: 'avenue', bridgeType: 'auto' }).nextCursor; // curved bridge with rshape
  cur = g.placeRctPiece(cur, 'straight', { layer: 'road', slope: -1, roadType: 'avenue', bridgeType: 'auto' }).nextCursor;

  // 2. Rail tunnel (trk=2, elec=1)
  for (let x = 25; x <= 27; x++) g.tile(x, 16).height = 3;
  assert.equal(g.buildTunnel(24, 16, 28, 16, { trk: 2, electric: true }).ok, true);

  // 3. Rail water bridge (trk=3, elec=1)
  for (let x = 25; x <= 27; x++) {
    g.tile(x, 22).terrain = 'water';
    g.tile(x, 22).height = 0;
  }
  assert.equal(g.buildRail(24, 22, 28, 22, { trk: 3, electric: true }).ok, true);

  // 4. 5x5 Spiral roundabout & keepClear 4-way junction
  const sp = buildSpiralRoundabout(g.state, g.state.company, 42, 22);
  assert.equal(sp.ok, true, `Spiral roundabout failed: ${sp.error}`);
  assert.equal(g.buildRoad(50, 20, 56, 20, { roadType: 'avenue' }).ok, true);
  assert.equal(g.buildRoad(53, 17, 53, 23, { roadType: 'avenue' }).ok, true);
  g.tile(53, 20).keepClear = 1;

  // Round-trip serialize -> deserialize
  const json = g.serialize();
  const loaded = Game.deserialize(json);

  assert.equal(loaded.state.map.tiles.length, g.state.map.tiles.length);
  for (let i = 0; i < g.state.map.tiles.length; i++) {
    assert.deepEqual(loaded.state.map.tiles[i], g.state.map.tiles[i], `Tile ${i} mismatch after round-trip`);
  }

  // Spot-check preserved fields & connectivity on loaded game
  const rampT = loaded.tile(13, 18);
  assert.deepEqual(rampT.bridgeRamp, { dir: 1, fromH: 1, toH: 2 });
  assert.equal(rampT.roadLanes, 4);
  assert.equal(rampT.lanes, 4);

  const overT = loaded.tile(15, 18);
  assert.equal(overT.overBridge, 'road');
  assert.equal(overT.overBits, 10);
  assert.equal(overT.road, 5);
  assert.equal(connected(loaded.state.map, 'road', 15, 17, 15, 18, 'ground'), true);
  assert.equal(connected(loaded.state.map, 'road', 14, 18, 15, 18, 'elevated'), true);
  assert.equal(connected(loaded.state.map, 'road', 15, 18, 16, 18, 'elevated'), true);

  const curvedT = loaded.tile(16, 18);
  assert.ok(Array.isArray(curvedT.rshape) && curvedT.rshape.length === 4, 'Curved bridge rshape preserved');
  assert.equal(curvedT.roadLanes, 4);
  assert.equal(curvedT.lanes, 4);

  assert.equal(loaded.tile(26, 16).tunnel, 1);
  assert.equal(loaded.tile(26, 16).trk, 2);
  assert.equal(loaded.tile(26, 16).elec, 1);
  assert.equal(connected(loaded.state.map, 'rail', 25, 16, 26, 16), true);

  assert.equal(loaded.tile(26, 22).terrain, 'water');
  assert.equal(loaded.tile(26, 22).trk, 3);
  assert.equal(loaded.tile(26, 22).elec, 1);
  assert.equal(connected(loaded.state.map, 'rail', 25, 22, 26, 22), true);

  assert.equal(loaded.tile(42, 22).roundaboutIsland, 1);
  assert.equal(loaded.tile(40, 22).roundabout, 1);
  assert.equal(loaded.tile(53, 20).keepClear, 1);
}

// =========================================================================
// (d) Save/Load migrate() hardening for Republic Mode lazy subsystems &
//     stripping transient v._customsExportedCargo from serialized vehicles
// =========================================================================
{
  const g = cleanFlatGame(1960, 1);
  // Simulate legacy partial subsystem state missing new fields
  g.state.customs = { monthKey: 0, prices: { export: {}, import: {} }, hardCurrency: 500 };
  g.state.construction = { nextId: 2, jobs: [], completed: 0, canceled: 0 };
  g.state.workforce = { year: 1960, month: 0, totalWorkers: 10, totalJobs: 20, employed: 10, unemployed: 0, byBuilding: {} };
  g.state.cityBuildings = [
    {
      id: 1,
      buildingId: 'cottage',
      originX: 10,
      originY: 10,
      w: 2,
      h: 2,
      stage: 1,
      progress: 30,
      site: { required: { steel: 4, concrete: 6 }, delivered: { steel: 2, concrete: 3 } },
    },
  ];
  g.state.vehicles.push({
    id: 42,
    modelId: 'eng_puffer',
    kind: 'train',
    cargoId: 'COAL',
    _customsExportedCargo: 'COAL',
  });

  const json = g.serialize();
  assert.equal(json.includes('_customsExportedCargo'), false, 'Transient _customsExportedCargo must not leak into serialized JSON');
  // Live vehicle object was not mutated during serialization
  assert.equal(g.state.vehicles[0]._customsExportedCargo, 'COAL');

  const loaded = Game.deserialize(json);
  assert.equal(Object.prototype.hasOwnProperty.call(loaded.state.vehicles[0], '_customsExportedCargo'), false);
  assert.deepEqual(loaded.state.customs.customsQueue, {
    cycleKey: -1,
    usedUnits: 0,
    capacity: 60,
    throttledUnits: 0,
    byStation: {},
  });
  assert.deepEqual(loaded.state.construction.offices, []);
  assert.equal(loaded.state.construction.nextOfficeId, 1);
  assert.deepEqual(loaded.state.workforce.deliveredByBuilding, {});
  const site = loaded.state.cityBuildings[0].site;
  assert.equal(site.phase, 'groundworks');
  assert.equal(site.laborDelivered, 0);
  assert.equal(site.laborRequired, 40);
  assert.equal(site.machineryEfficiency, 0);
}

console.log('saveRoundTripAndSim.test.js: ALL TESTS PASSED');
