import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { getDepositAt } from '../js/simulation/deposits.js';
import { setSetting } from '../js/simulation/settings.js';
import { KMH_TO_TILES_PER_TICK } from '../js/simulation/loco/vehicleMotion.js';
import { COLLISION_WRECK_TICKS_MAJOR } from '../js/simulation/collisionSim.js';
import { sampleTimeOfDayGrade, getBuildingEmissiveProfile } from '../js/renderer/timeOfDayGrade.js';
import { drawWarmEmissivePools, drawTimeOfDayColorGrade } from '../js/renderer/layers/colorGradePass.js';
import { resolveParallelPolePlacement } from '../js/renderer/layers/lightPoles.js';

function createMockCanvas2d() {
  const ctx = {
    saveCount: 0,
    restoreCount: 0,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    fillRectCalls: 0,
    arcCalls: 0,
    ellipseCalls: 0,
    strokeCalls: 0,
    save() { this.saveCount++; },
    restore() { this.restoreCount++; },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() { this.arcCalls++; },
    ellipse() { this.ellipseCalls++; },
    fill() {},
    stroke() { this.strokeCalls++; },
    fillRect() { this.fillRectCalls++; },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
  };
  return ctx;
}

describe('E2E Multi-System Integration: Nation Mode, Twin Rail, Collisions, & 24h Grading', () => {
  test('E2E Scenario 1 — Stone-Age Frontier Nation Lifecycle across 6 full days (576 ticks)', () => {
    const game = Game.create({
      seed: 12,
      width: 64,
      height: 64,
      nationMode: true,
      frontier: true,
    });
    const state = game.state;

    // Frontier mode starts with zero towns and zero classic cityBuildings
    expect(state.towns.length).toBe(0);
    expect(state.cityBuildings.length).toBe(0);
    expect(state.industries.length).toBe(0);

    // Find real timber and stone deposits + clear land tiles on the generated map
    let timberTile = null;
    let stoneTile = null;
    const clearTiles = [];
    for (let y = 2; y < state.map.height - 2; y++) {
      for (let x = 2; x < state.map.width - 2; x++) {
        const tile = state.map.tiles[y * state.map.width + x];
        if (!tile || tile.terrain === 'water') continue;
        const dep = getDepositAt(state.map, x, y);
        if (dep && dep.type === 'timber' && !timberTile) {
          timberTile = { x, y, dep };
        } else if (dep && dep.type === 'stone' && !stoneTile) {
          stoneTile = { x, y, dep };
        } else if (!dep && clearTiles.length < 6) {
          // Ensure spacing so 2x1 footprints cannot overlap
          const tooClose = clearTiles.some((c) => Math.abs(c.x - x) <= 2 && Math.abs(c.y - y) <= 2);
          if (!tooClose) clearTiles.push({ x, y });
        }
      }
    }

    expect(timberTile).not.toBeNull();
    expect(stoneTile).not.toBeNull();
    expect(clearTiles.length).toBeGreaterThanOrEqual(3);

    // Start Stone-Age buildings: timber_camp (on timber), flint_quarry (on stone), mudbrick_huts, elder_circle
    const resTimber = game.startNationConstruction('timber_camp', timberTile.x, timberTile.y);
    expect(resTimber.ok).toBe(true);

    const resStone = game.startNationConstruction('flint_quarry', stoneTile.x, stoneTile.y);
    expect(resStone.ok).toBe(true);

    const resHuts = game.startNationConstruction('mudbrick_huts', clearTiles[0].x, clearTiles[0].y);
    expect(resHuts.ok).toBe(true);

    const resElder = game.startNationConstruction('elder_circle', clearTiles[1].x, clearTiles[1].y);
    expect(resElder.ok).toBe(true);

    // Verify Era-2 masonry_school is properly tech-locked in Stone Age
    const resMasonry = game.startNationConstruction('masonry_school', clearTiles[2].x, clearTiles[2].y);
    expect(resMasonry.ok).toBe(false);
    expect(resMasonry.reason).toBe('tech_locked');

    // Record stockpile immediately after starting construction (starter materials pulled into sites)
    const timberAfterStart = state.nationStockpile.timber;
    const stoneAfterStart = state.nationStockpile.stone;

    // Start Stone-Age research ('carpentry_timber' requires 'foraging_stone', cost 20 RP)
    const resResearch = game.startNationResearch('carpentry_timber');
    expect(resResearch.ok).toBe(true);

    // Advance 96 ticks/day * 6 days = 576 ticks
    for (let t = 0; t < 576; t++) {
      game.step();
    }

    // Verify no towns or classic cityBuildings leaked into frontier nation mode
    expect(state.towns.length).toBe(0);
    expect(state.cityBuildings.length).toBe(0);

    // Verify all 4 construction sites completed into nationBuildings
    expect(state.nationConstructionSites.length).toBe(0);
    expect(state.nationBuildings.length).toBe(4);
    const builtIds = state.nationBuildings.map((b) => b.buildingId);
    expect(builtIds).toContain('timber_camp');
    expect(builtIds).toContain('flint_quarry');
    expect(builtIds).toContain('mudbrick_huts');
    expect(builtIds).toContain('elder_circle');

    // Verify extractor production grew the stockpile
    expect(state.nationStockpile.timber).toBeGreaterThan(timberAfterStart);
    expect(state.nationStockpile.stone).toBeGreaterThan(stoneAfterStart);

    // Verify research points accumulated and unlocked carpentry_timber
    expect(state.nation.totalRp).toBeGreaterThan(0);
    expect(state.nation.unlocked).toContain('carpentry_timber');

    // Verify Nation Chronicle recorded milestones
    expect(state.nationChronicle.length).toBeGreaterThan(0);
    expect(state.nationMilestonesUnlocked.length).toBeGreaterThan(0);
  });

  test('E2E Scenario 2 — Twin Parallel Rail + Opposite Signals + Staggered Light Poles', () => {
    const game = Game.create({ editor: true, emptyFlat: true, width: 32, height: 32 });
    game.addCash(500000);

    const path = [];
    for (let x = 10; x <= 22; x++) {
      path.push({ x, y: 10 });
    }

    const res = game.buildTwinRailPath(path, { autoSignals: true });
    expect(res.ok).toBe(true);
    expect(res.signalsPlaced).toBeGreaterThan(0);

    const W = game.state.map.width;
    const signalsA = [];
    const signalsB = [];

    // Verify 2 parallel rail tracks exist at y=10 and y=11
    for (let x = 10; x <= 22; x++) {
      const tileA = game.state.map.tiles[10 * W + x];
      const tileB = game.state.map.tiles[11 * W + x];
      expect(tileA.rail).toBeTruthy();
      expect(tileB.rail).toBeTruthy();
      if (tileA.signal) signalsA.push(tileA.signal);
      if (tileB.signal) signalsB.push(tileB.signal);
    }

    // Verify opposite one-way signals are placed on Track A vs Track B
    expect(signalsA.length).toBeGreaterThan(0);
    expect(signalsB.length).toBeGreaterThan(0);
    for (const s of signalsA) expect(s.type).toBe('oneway');
    for (const s of signalsB) expect(s.type).toBe('oneway');
    expect(signalsA[0].dir).toBe(2); // East
    expect(signalsB[0].dir).toBe(8); // West

    // Verify resolveParallelPolePlacement places staggered outer-shoulder light poles
    const polesA = [];
    const polesB = [];
    for (let x = 11; x <= 21; x++) {
      const pA = resolveParallelPolePlacement(game.state.map, x, 10);
      const pB = resolveParallelPolePlacement(game.state.map, x, 11);
      if (pA) polesA.push(pA);
      if (pB) polesB.push(pB);
    }

    expect(polesA.length).toBeGreaterThan(0);
    expect(polesB.length).toBeGreaterThan(0);
    for (const p of polesA) {
      expect(p.kind).toBe('rail');
      expect(p.side).toBe(-1); // outer shoulder on y=10
    }
    for (const p of polesB) {
      expect(p.kind).toBe('rail');
      expect(p.side).toBe(1); // outer shoulder on y=11
    }
    // Staggered: Track A poles and Track B poles sit on opposite parity x-coordinates
    const xSetA = new Set(polesA.map((p) => p.x));
    const xSetB = new Set(polesB.map((p) => p.x));
    for (const x of xSetA) {
      expect(xSetB.has(x)).toBe(false);
    }
  });

  test('E2E Scenario 3 — Live Realistic Collision & Wreck Recovery inside Game.step()', () => {
    const game = Game.create({ editor: true, emptyFlat: true, width: 32, height: 32 });
    game.addCash(500000);
    setSetting(game.state, 'realisticCollisions', true);

    // Build an unsignalled single-track rail line along y=10
    const buildRes = game.buildRail(2, 10, 28, 10);
    expect(buildRes.ok).toBe(true);

    const makeRailPath = (xStart, dx, len) => {
      const p = [];
      for (let i = 0; i < len; i++) p.push({ x: xStart + i * dx, y: 10 });
      return p;
    };

    const speed = 50 * KMH_TO_TILES_PER_TICK;
    // v1 heading east from x=10, v2 heading west from x=14, v3 trailing behind v1 at x=3
    const v1 = {
      id: 101, kind: 'train', modelId: 'eng_puffer', ownerId: null,
      state: 'running', speed, maxSpeed: speed, wagons: 1, progress: 0,
      tx: 10, ty: 10, path: makeRailPath(8, 1, 15), pathIndex: 2,
      history: [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }],
      orders: [], orderIndex: 0, cargoId: 'PASS', load: { amount: 10 },
    };
    const v2 = {
      id: 102, kind: 'train', modelId: 'eng_puffer', ownerId: null,
      state: 'running', speed, maxSpeed: speed, wagons: 1, progress: 0,
      tx: 14, ty: 10, path: makeRailPath(16, -1, 15), pathIndex: 2,
      history: [{ x: 14, y: 10 }, { x: 15, y: 10 }, { x: 16, y: 10 }],
      orders: [], orderIndex: 0, cargoId: 'PASS', load: { amount: 8 },
    };
    const v3 = {
      id: 103, kind: 'train', modelId: 'eng_puffer', ownerId: null,
      state: 'running', speed: speed * 0.5, maxSpeed: speed * 0.5, wagons: 1, progress: 0,
      tx: 3, ty: 10, path: makeRailPath(2, 1, 20), pathIndex: 1,
      history: [{ x: 3, y: 10 }, { x: 2, y: 10 }],
      orders: [], orderIndex: 0, cargoId: 'PASS', load: { amount: 0 },
    };

    game.state.vehicles.push(v1, v2, v3);

    const crashEvents = [];
    game.on('crash', (ev) => crashEvents.push(ev));

    // Step until head-on impact
    let impactTick = -1;
    for (let t = 0; t < 120; t++) {
      game.step();
      if (crashEvents.length > 0) {
        impactTick = t;
        break;
      }
    }

    expect(impactTick).toBeGreaterThanOrEqual(0);
    expect(crashEvents[0].severity).toBe('major');
    expect(v1.state).toBe('crashed');
    expect(v2.state).toBe('crashed');
    expect(v1.wreckTicks).toBe(COLLISION_WRECK_TICKS_MAJOR);
    expect(v2.wreckTicks).toBe(COLLISION_WRECK_TICKS_MAJOR);
    expect(COLLISION_WRECK_TICKS_MAJOR).toBe(192);

    // Continue stepping 200 ticks: wrecks count down to 0 and are cleanly removed
    for (let t = 0; t < 200; t++) {
      game.step();
    }

    expect(v1.wreckTicks).toBe(0);
    expect(v2.wreckTicks).toBe(0);
    const remainingIds = game.state.vehicles.map((v) => v.id);
    expect(remainingIds).not.toContain(101);
    expect(remainingIds).not.toContain(102);
    expect(remainingIds).toContain(103);
  });

  test('E2E Scenario 4 — Marco Bucci 24h Color Grade + Light Poles + Emissive Pools', () => {
    const game = Game.create({ editor: true, emptyFlat: true, width: 32, height: 32 });
    game.addCash(500000);

    // Build twin parallel rail corridor + lit nation buildings + running train
    const path = [];
    for (let x = 8; x <= 20; x++) path.push({ x, y: 12 });
    const railRes = game.buildTwinRailPath(path, { autoSignals: true });
    expect(railRes.ok).toBe(true);

    game.state.nationBuildings = [
      { id: 'nb_1', buildingId: 'elder_circle', x: 10, y: 8 },
      { id: 'nb_2', buildingId: 'mudbrick_huts', x: 14, y: 8 },
    ];
    game.state.vehicles = [
      {
        id: 201, kind: 'train', state: 'running', speed: 0.2,
        x: 12, y: 12, tx: 12, ty: 12, dir: 2,
      },
    ];

    const middayGrade = sampleTimeOfDayGrade(13.0);
    const nightGrade = sampleTimeOfDayGrade(0.0);

    expect(middayGrade.emissiveStrength).toBe(0);
    expect(nightGrade.emissiveStrength).toBe(1);

    const range = { x0: 0, x1: 31, y0: 0, y1: 31 };
    const viewport = { width: 1280, height: 720 };

    // Midday pass
    const middayCtx = createMockCanvas2d();
    const middayColor = drawTimeOfDayColorGrade(middayCtx, middayGrade, viewport);
    const middayPools = drawWarmEmissivePools(
      middayCtx,
      game.state,
      null,
      range,
      middayGrade,
      getBuildingEmissiveProfile,
      10,
    );
    expect(middayColor.applied).toBe(true);
    expect(middayColor.layers).toBe(4);
    expect(middayPools.poolsDrawn).toBe(0);
    expect(middayCtx.saveCount).toBe(middayCtx.restoreCount);

    // Deep Night pass
    const nightCtx = createMockCanvas2d();
    const nightColor = drawTimeOfDayColorGrade(nightCtx, nightGrade, viewport);
    const nightPools = drawWarmEmissivePools(
      nightCtx,
      game.state,
      null,
      range,
      nightGrade,
      getBuildingEmissiveProfile,
      10,
    );
    expect(nightColor.applied).toBe(true);
    expect(nightColor.layers).toBe(5); // 4 split-tone + nocturnal lunar sheen (bf331fe)
    expect(nightPools.poolsDrawn).toBeGreaterThan(0);
    expect(nightCtx.saveCount).toBe(nightCtx.restoreCount);
  });
});
