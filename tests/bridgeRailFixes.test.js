import assert from 'node:assert/strict';
import { flatGame as makeFlatGame } from './helpers.js';
import { Heights } from '../js/renderer/heights.js';

function cleanFlatGame(year = 2025, baseHeight = 2) {
  const g = makeFlatGame();
  g.state.company.money = 1e7;
  g.state.date.year = year;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = baseHeight;
    t.road = 0;
    t.rail = 0;
    t.tram = 0;
    delete t.building;
    delete t.owner;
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
  }
  return g;
}

// =========================================================================
// (a) Road land bridges preserve roadType/lanes/highway/avenue;
//     Rail land bridges preserve trk/elec and validate trackTypeAvailable;
//     Ground layer fields on overBridge tiles are NOT overwritten.
// =========================================================================
{
  const g = cleanFlatGame(2025, 3);
  // Valley along x = 21..23 at y = 20
  for (let x = 21; x <= 23; x++) g.tile(x, 20).height = 1;
  // Ground monorail + electric line at x = 22 crossing the valley N-S
  const railUnder = g.buildRail(22, 17, 22, 23, { trk: 2, electric: true });
  assert.equal(railUnder.ok, true, `ground rail failed: ${railUnder.error}`);
  const railBitsBefore = g.tile(22, 20).rail;

  // Build highway road land bridge (roadType: 'highway' => 4 lanes, highway: true)
  const rb = g.buildRoadBridge(20, 20, 24, 20, { roadType: 'highway' });
  assert.equal(rb.ok, true, `road bridge failed: ${rb.error}`);
  for (let x = 20; x <= 24; x++) {
    const t = g.tile(x, 20);
    assert.equal(t.roadType, 'highway', `tile (${x},20) missing roadType`);
    assert.equal(t.lanes, 4, `tile (${x},20) missing lanes`);
    assert.equal(t.roadLanes, 4, `tile (${x},20) missing roadLanes`);
    assert.equal(t.highway, 1, `tile (${x},20) missing highway`);
    assert.equal(t.avenue, 1, `tile (${x},20) missing avenue=1 for lanes>=4`);
  }
  // Overpass tile keeps ground rail fields intact
  const overTile = g.tile(22, 20);
  assert.equal(overTile.overBridge, 'road');
  assert.equal(overTile.rail, railBitsBefore);
  assert.equal(overTile.trk, 2);
  assert.equal(overTile.elec, 1);

  // Raw opts.lanes + opts.highway without roadType
  for (let x = 21; x <= 23; x++) g.tile(x, 26).height = 1;
  const rb2 = g.buildRoadBridge(20, 26, 24, 26, { lanes: 6, highway: true });
  assert.equal(rb2.ok, true, `raw lanes road bridge failed: ${rb2.error}`);
  for (let x = 20; x <= 24; x++) {
    const t = g.tile(x, 26);
    assert.equal(t.lanes, 6);
    assert.equal(t.roadLanes, 6);
    assert.equal(t.highway, 1);
    assert.equal(t.avenue, 1);
  }
}

{
  // Rail land bridge: preserves trk & elec, validates trackTypeAvailable, keeps ground road fields intact
  const gEarly = cleanFlatGame(1960, 3);
  for (let x = 21; x <= 23; x++) gEarly.tile(x, 20).height = 1;
  const tooEarly = gEarly.buildLandBridge(20, 20, 24, 20, { trk: 2 }); // Monorail intro 1998
  assert.equal(tooEarly.ok, false, 'monorail land bridge should fail before 1998');

  const g = cleanFlatGame(2025, 3);
  for (let x = 21; x <= 23; x++) g.tile(x, 20).height = 1;
  const roadUnder = g.buildRoad(22, 17, 22, 23, { roadType: 'avenue' });
  assert.equal(roadUnder.ok, true, `ground road failed: ${roadUnder.error}`);
  const roadBitsBefore = g.tile(22, 20).road;

  const lb = g.buildLandBridge(20, 20, 24, 20, { trk: 3, electric: true }); // Maglev + electric
  assert.equal(lb.ok, true, `rail land bridge failed: ${lb.error}`);
  for (let x = 20; x <= 24; x++) {
    const t = g.tile(x, 20);
    assert.equal(t.trk, 3, `tile (${x},20) missing trk=3`);
    assert.equal(t.elec, 1, `tile (${x},20) missing elec=1`);
  }
  const under = g.tile(22, 20);
  assert.equal(under.overBridge, 'rail');
  assert.equal(under.road, roadBitsBefore);
  assert.equal(under.roadType, 'avenue');
  assert.equal(under.roadLanes, 4);
}

// =========================================================================
// (b) Rail tunnels and water bridges preserve trk and elec
// =========================================================================
{
  const g = cleanFlatGame(2025, 1);
  // Hill at x = 21..23, y = 15 for rail tunnel
  for (let x = 21; x <= 23; x++) g.tile(x, 15).height = 3;
  const tun = g.buildTunnel(20, 15, 24, 15, { trk: 2, electric: true });
  assert.equal(tun.ok, true, `rail tunnel failed: ${tun.error}`);
  for (let x = 20; x <= 24; x++) {
    const t = g.tile(x, 15);
    assert.equal(t.trk, 2, `tunnel tile (${x},15) missing trk=2`);
    assert.equal(t.elec, 1, `tunnel tile (${x},15) missing elec=1`);
  }
  assert.equal(g.tile(20, 15).tunnelPortal, 1);
  assert.equal(g.tile(22, 15).tunnel, 1);
  assert.equal(g.tile(24, 15).tunnelPortal, 1);

  // Water bridge via buildRail across water tiles at x = 21..23, y = 25
  for (let x = 21; x <= 23; x++) {
    g.tile(x, 25).terrain = 'water';
    g.tile(x, 25).height = 0;
  }
  const wb = g.buildRail(20, 25, 24, 25, { trk: 3, electric: true });
  assert.equal(wb.ok, true, `water rail bridge failed: ${wb.error}`);
  for (let x = 20; x <= 24; x++) {
    const t = g.tile(x, 25);
    assert.equal(t.trk, 3, `water bridge tile (${x},25) missing trk=3`);
    assert.equal(t.elec, 1, `water bridge tile (${x},25) missing elec=1`);
  }
  assert.equal(g.tile(22, 25).terrain, 'water');
}

// =========================================================================
// (c) game.undo() reverts buildRail, buildTunnel, buildLandBridge, buildRailPath
// =========================================================================
{
  // 1. buildRail + undo
  const g = cleanFlatGame(2025, 2);
  let cash = g.state.company.money;
  assert.equal(g.buildRail(10, 10, 15, 10, { electric: true }).ok, true);
  assert.ok(g.state.company.money < cash);
  assert.ok(g.tile(12, 10).rail > 0);
  assert.equal(g.undo().ok, true);
  for (let x = 10; x <= 15; x++) {
    assert.equal(g.tile(x, 10).rail, 0);
    assert.equal(g.tile(x, 10).elec, undefined);
  }
  assert.equal(g.state.company.money, cash);

  // 2. buildTunnel + undo
  for (let x = 11; x <= 13; x++) g.tile(x, 14).height = 4;
  cash = g.state.company.money;
  assert.equal(g.buildTunnel(10, 14, 14, 14, { trk: 2, electric: true }).ok, true);
  assert.equal(g.tile(12, 14).tunnel, 1);
  assert.equal(g.undo().ok, true);
  for (let x = 10; x <= 14; x++) {
    assert.equal(g.tile(x, 14).rail, 0);
    assert.equal(g.tile(x, 14).tunnel, undefined);
    assert.equal(g.tile(x, 14).tunnelPortal, undefined);
    assert.equal(g.tile(x, 14).playerTunnel, undefined);
  }
  assert.equal(g.state.company.money, cash);

  // 3. buildLandBridge + undo
  for (let x = 11; x <= 13; x++) g.tile(x, 18).height = 0;
  cash = g.state.company.money;
  assert.equal(g.buildLandBridge(10, 18, 14, 18, { trk: 2 }).ok, true);
  assert.equal(g.tile(12, 18).bridgeDeck, 2);
  assert.equal(g.undo().ok, true);
  for (let x = 10; x <= 14; x++) {
    assert.equal(g.tile(x, 18).rail, 0);
    assert.equal(g.tile(x, 18).bridgeDeck, undefined);
    assert.equal(g.tile(x, 18).playerBridge, undefined);
  }
  assert.equal(g.state.company.money, cash);

  // 4. buildRailPath + undo
  const path = [
    { x: 10, y: 22 }, { x: 11, y: 22 }, { x: 12, y: 22 },
    { x: 12, y: 23 }, { x: 12, y: 24 },
  ];
  cash = g.state.company.money;
  assert.equal(g.buildRailPath(path, { electric: true }).ok, true);
  for (const p of path) assert.ok(g.tile(p.x, p.y).rail > 0);
  assert.equal(g.undo().ok, true);
  for (const p of path) {
    assert.equal(g.tile(p.x, p.y).rail, 0);
    assert.equal(g.tile(p.x, p.y).elec, undefined);
  }
  assert.equal(g.state.company.money, cash);

  // dryRun must not push onto undoStack
  const stackBefore = (g.state.undoStack || []).length;
  assert.equal(g.buildRail(10, 10, 15, 10, { dryRun: true }).ok, true);
  assert.equal((g.state.undoStack || []).length, stackBefore);
}

// =========================================================================
// (d) Heights.surfaceH(x, y, layer) separates overpass deck from ground underpass
// =========================================================================
{
  const g = cleanFlatGame(2025, 3);
  // Flatten a 5x5 valley floor at height 1 around (22, 20) so all 4 corners of (22, 20) are height 1
  for (let y = 18; y <= 22; y++) {
    for (let x = 20; x <= 24; x++) g.tile(x, y).height = 1;
  }
  // Heads at (19, 20) and (25, 20) stay at height 3
  assert.equal(g.buildRoad(22, 17, 22, 23).ok, true);
  assert.equal(g.buildLandBridge(19, 20, 25, 20).ok, true);

  const over = g.tile(22, 20);
  assert.equal(over.overBridge, 'rail');
  assert.equal(over.bridgeDeck, 3);

  const heights = new Heights(g.state.map);
  assert.equal(heights.surfaceH(22, 20, 'road'), 1, 'road vehicle under rail overpass should stay at ground height 1');
  assert.equal(heights.surfaceH(22, 20, 'rail'), 3, 'rail vehicle on rail overpass should sit at bridgeDeck 3');
  assert.equal(heights.surfaceH(22, 20), 3, 'default surfaceH without layer still returns bridgeDeck');

  // Also verify bridgeRamp is skipped for vehicles passing underneath an overpass
  over.bridgeRamp = { dir: 1, fromH: 1, toH: 3 };
  assert.equal(heights.surfaceH(22, 20, 'road'), 1, 'road vehicle under rail ramp overpass should still stay at ground height 1');
  assert.equal(heights.surfaceH(22, 20, 'rail'), 2, 'rail vehicle on rail ramp midpoint should sit at ramp height 2');
}

console.log('bridgeRailFixes.test.js: ALL TESTS PASSED');
