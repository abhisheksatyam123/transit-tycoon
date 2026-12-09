/**
 * Wave 1 Track D tests:
 *  - Republic Root-Cause Diagnostics (diagChecksRepublic.js + diagnostics.js)
 *  - Utility & Bottleneck Map Overlays (utilityOverlays.js + lensDock.js)
 *  - Dependency Chain (supplyChain.js: buildDependencyChain)
 *  - Self-Sufficiency KPIs (trade.js: computeSelfSufficiencyKpis)
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { checkRepublicBottlenecks } from '../js/simulation/diagChecksRepublic.js';
import { runDiagnostics, diagStages, issueFamily, dedupIssues } from '../js/simulation/diagnostics.js';
import {
  UTILITY_OVERLAY_MODES,
  collectUtilityOverlayItems,
  drawUtilityOverlay,
  toggleUtilityOverlay,
  getUtilityOverlayMode,
} from '../js/renderer/layers/utilityOverlays.js';
import { buildDependencyChain } from '../js/ui/windows/supplyChain.js';
import { computeSelfSufficiencyKpis } from '../js/ui/windows/trade.js';
import { customsBayCycleKey, CUSTOMS_BAY_CAPACITY } from '../js/simulation/customs.js';

function makeMockCtx() {
  const calls = { fill: 0, stroke: 0, fillText: [] };
  return {
    calls,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() { calls.fill++; },
    stroke() { calls.stroke++; },
    fillText(txt) { calls.fillText.push(txt); },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
  };
}

describe('Republic Root-Cause Diagnostics', () => {
  test('classic mode with empty cityBuildings and Republic settings off produces 0 Republic issues', () => {
    const g = flatGame();
    const rep = checkRepublicBottlenecks(g.state);
    expect(rep).toEqual([]);
    const all = runDiagnostics(g);
    expect(all.filter((i) => String(i.id).startsWith('republic-'))).toEqual([]);
    // Stage is registered in diagStages()
    expect(diagStages().length).toBe(9);
  });

  test('emits all 8 typed click-to-focus Republic root-cause issues with (x, y) and buildingId without mutating state', () => {
    const g = flatGame();
    const s = g.state;
    setSetting(s, 'powerGrid', true);
    setSetting(s, 'waterNetwork', true);
    setSetting(s, 'workforce', true);
    setSetting(s, 'physicalResources', true);
    setSetting(s, 'materialConstruction', true);
    setSetting(s, 'customs', true);

    s.cityBuildings = [
      // 1. Powered workplace with powerRatio === 0 (blackout) & staffingRatio === 0 (no commuters)
      {
        id: 101,
        buildingId: 'steel_mill',
        originX: 10,
        originY: 12,
        stage: 3,
        jobs: 120,
        storage: { steel: 40 },
        bottleneck: 'storage_full',
      },
      // 2. Workplace with waterRatio === 0 (water dry)
      {
        id: 102,
        buildingId: 'concrete_plant',
        originX: 15,
        originY: 18,
        stage: 3,
        jobs: 80,
      },
      // 3. Sewage plant on overflowing water network
      {
        id: 103,
        buildingId: 'sewage_plant',
        originX: 20,
        originY: 22,
        stage: 3,
        jobs: 20,
      },
      // 4. Stalled construction site
      {
        id: 104,
        buildingId: 'car_factory',
        originX: 25,
        originY: 26,
        stage: 1,
        site: { stallReason: 'out_of_materials', required: { steel: 10 }, delivered: { steel: 0 } },
      },
      // 5. Customs house
      {
        id: 105,
        buildingId: 'customs_house',
        originX: 2,
        originY: 4,
        stage: 3,
      },
      // 6. Research lab
      {
        id: 106,
        buildingId: 'research_lab',
        originX: 30,
        originY: 32,
        stage: 3,
        jobs: 60,
      },
    ];

    s.powerGrid = {
      networks: [{ id: 0, supply: 0, demand: 200, ratio: 0, nodes: [] }],
      byBuilding: { 101: 0, 102: 1, 106: 1 },
      unpowered: 1,
    };
    s.waterNetwork = {
      networks: [{ id: 0, supply: 0, demand: 100, ratio: 0, sewageCapacity: 40, sewageDemand: 100, sewageRatio: 0.4, nodes: [103] }],
      byBuilding: { 102: 0 },
      dry: 1,
    };
    s.workforce = {
      byBuilding: {
        101: { jobs: 120, staffed: 0 },
        102: { jobs: 80, staffed: 80 },
        103: { jobs: 20, staffed: 20 },
        106: { jobs: 60, staffed: 60 },
      },
    };
    const cycleKey = customsBayCycleKey(s);
    s.customs = {
      hardCurrency: 500,
      customsQueue: { cycleKey, usedUnits: CUSTOMS_BAY_CAPACITY, throttledUnits: 12 },
      monthExports: {},
      monthImports: {},
      exports: {},
      imports: {},
      blockedExports: {},
      blockedUnits: 0,
    };
    s.research = {
      pauseReason: 'Lab unpowered or unstaffed',
    };

    const beforeSnap = JSON.stringify(s);
    const issues = checkRepublicBottlenecks(s);
    expect(JSON.stringify(s)).toBe(beforeSnap);

    const byPrefix = (prefix) => issues.find((i) => i.id.startsWith(prefix));

    const blackout = byPrefix('republic-blackout:');
    expect(blackout).toBeDefined();
    expect(blackout.severity).toBe('error');
    expect(blackout.buildingId).toBe(101);
    expect(blackout.x).toBe(10);
    expect(blackout.y).toBe(12);

    const waterDry = byPrefix('republic-water-dry:');
    expect(waterDry).toBeDefined();
    expect(waterDry.severity).toBe('warn');
    expect(waterDry.buildingId).toBe(102);
    expect(waterDry.x).toBe(15);
    expect(waterDry.y).toBe(18);

    const sewage = byPrefix('republic-sewage-overflow:');
    expect(sewage).toBeDefined();
    expect(sewage.severity).toBe('error');
    expect(sewage.buildingId).toBe(103);
    expect(sewage.x).toBe(20);
    expect(sewage.y).toBe(22);

    const storageFull = byPrefix('republic-storage-full:');
    expect(storageFull).toBeDefined();
    expect(storageFull.severity).toBe('warn');
    expect(storageFull.buildingId).toBe(101);

    const noCommuters = byPrefix('republic-no-commuters:');
    expect(noCommuters).toBeDefined();
    expect(noCommuters.severity).toBe('warn');
    expect(noCommuters.buildingId).toBe(101);

    const siteStalled = byPrefix('republic-site-stalled:');
    expect(siteStalled).toBeDefined();
    expect(siteStalled.severity).toBe('warn');
    expect(siteStalled.buildingId).toBe(104);
    expect(siteStalled.x).toBe(25);
    expect(siteStalled.y).toBe(26);

    const customsCongested = byPrefix('republic-customs-congested');
    expect(customsCongested).toBeDefined();
    expect(customsCongested.severity).toBe('warn');
    expect(customsCongested.buildingId).toBe(105);
    expect(customsCongested.x).toBe(2);
    expect(customsCongested.y).toBe(4);

    const researchPaused = byPrefix('republic-research-paused');
    expect(researchPaused).toBeDefined();
    expect(researchPaused.severity).toBe('warn');
    expect(researchPaused.buildingId).toBe(106);
    expect(researchPaused.x).toBe(30);
    expect(researchPaused.y).toBe(32);

    // Verify issueFamily & dedupIssues handle buildingId cleanly
    expect(issueFamily(blackout)).toBe('republic-blackout');
    const deduped = dedupIssues([blackout, { ...blackout }]);
    expect(deduped.length).toBe(1);
    expect(deduped[0].count).toBe(2);
    expect(deduped[0].buildingId).toBe(101);
  });
});

describe('Utility & Bottleneck Map Overlays', () => {
  test('supports power, water, storage, and workforce modes with zero mutation', () => {
    expect(UTILITY_OVERLAY_MODES).toEqual(['power', 'water', 'storage', 'workforce', 'heating']);

    const g = flatGame();
    const s = g.state;
    setSetting(s, 'powerGrid', true);
    setSetting(s, 'waterNetwork', true);
    setSetting(s, 'workforce', true);

    s.cityBuildings = [
      { id: 1, buildingId: 'coal_power_plant', originX: 5, originY: 5, stage: 3, lastRan: true },
      { id: 2, buildingId: 'steel_mill', originX: 8, originY: 8, stage: 3, jobs: 120, storage: { steel: 40 }, bottleneck: 'storage_full' },
      { id: 3, buildingId: 'warehouse', originX: 10, originY: 10, stage: 3, storage: { steel: 100 } },
      { id: 4, buildingId: 'water_pump', originX: 12, originY: 12, stage: 3, lastRan: true },
    ];
    s.powerGrid = { networks: [], byBuilding: { 2: 0 }, unpowered: 1 };
    s.waterNetwork = { networks: [], byBuilding: { 2: 0.5 }, dry: 0 };
    s.workforce = { byBuilding: { 2: { jobs: 120, staffed: 0 } } };

    const snap = JSON.stringify(s);

    const powerItems = collectUtilityOverlayItems(s, 'power');
    expect(powerItems.find((i) => i.buildingId === 1).status).toBe('ok');
    expect(powerItems.find((i) => i.buildingId === 2).status).toBe('critical');

    const waterItems = collectUtilityOverlayItems(s, 'water');
    expect(waterItems.find((i) => i.buildingId === 4).status).toBe('ok');
    expect(waterItems.find((i) => i.buildingId === 2).status).toBe('warn');

    const storageItems = collectUtilityOverlayItems(s, 'storage');
    expect(storageItems.find((i) => i.buildingId === 2).status).toBe('critical');
    expect(storageItems.find((i) => i.buildingId === 3).status).toBe('ok');

    const workforceItems = collectUtilityOverlayItems(s, 'workforce');
    expect(workforceItems.find((i) => i.buildingId === 2).status).toBe('critical');

    // Pure canvas draw across all 4 modes
    for (const mode of UTILITY_OVERLAY_MODES) {
      const ctx = makeMockCtx();
      const count = drawUtilityOverlay(ctx, s, null, { mode });
      expect(count).toBeGreaterThan(0);
      expect(ctx.calls.fill).toBeGreaterThan(0);
      expect(ctx.calls.stroke).toBeGreaterThan(0);
    }

    // Zero mutation
    expect(JSON.stringify(s)).toBe(snap);

    // Toggle / cycle helpers
    const renderer = { overlay: {} };
    expect(getUtilityOverlayMode(renderer)).toBe(false);
    expect(toggleUtilityOverlay(renderer, 'power')).toBe('power');
    expect(toggleUtilityOverlay(renderer, 'water')).toBe('water');
    expect(toggleUtilityOverlay(renderer, 'water')).toBe(false);
    expect(toggleUtilityOverlay(renderer)).toBe('power');
    expect(toggleUtilityOverlay(renderer)).toBe('water');
  });
});

describe('Dependency Chain & Self-Sufficiency KPIs', () => {
  test('buildDependencyChain traces Upstream -> Storage -> Downstream with live shortage & backpressure badges', () => {
    const state = {
      cityBuildings: [
        { id: 1, buildingId: 'steel_mill', originX: 4, originY: 4, stage: 3, storage: { steel: 40 }, bottleneck: 'storage_full', lastRan: true },
        { id: 2, buildingId: 'warehouse', originX: 6, originY: 6, stage: 3, storage: { steel: 150 } },
        { id: 3, buildingId: 'car_factory', originX: 8, originY: 8, stage: 3, storage: { steel: 0 }, lastRan: false },
        { id: 4, buildingId: 'auto_workshop', originX: 9, originY: 9, stage: 1, site: { stallReason: 'out_of_materials', required: { steel: 5 }, delivered: { steel: 1 } } },
      ],
      supplyChain: {
        stockpile: { steel: 190 },
        shortages: [{ resource: 'steel', message: 'Steel shortage' }],
      },
    };

    const chain = buildDependencyChain(state, 'steel');
    expect(chain.resourceId).toBe('steel');
    expect(chain.upstream.length).toBe(1);
    expect(chain.upstream[0].status).toBe('backpressure');
    expect(chain.upstream[0].badge).toBe('Backpressure');

    expect(chain.storage.length).toBe(2);
    expect(chain.totalStored).toBe(190);
    expect(chain.totalProduction).toBe(4);

    expect(chain.downstream.length).toBe(2);
    expect(chain.downstream.some((d) => d.status === 'shortage')).toBe(true);
    expect(chain.hasBackpressure).toBe(true);
    expect(chain.hasShortage).toBe(true);
    expect(chain.badges).toContain('Shortage');
    expect(chain.badges).toContain('Backpressure');
  });

  test('computeSelfSufficiencyKpis computes bay utilization, self-sufficiency ratio, and local vs hard currency', () => {
    const g = flatGame();
    const s = g.state;
    setSetting(s, 'customs', true);
    s.company.money = 125000;
    const cycleKey = customsBayCycleKey(s);
    s.customs = {
      hardCurrency: 4200,
      customsQueue: { cycleKey, usedUnits: 30, throttledUnits: 0 },
      monthExports: { steel: 10 },
      monthImports: { coal: 20 },
      exports: { steel: 50 },
      imports: { coal: 25 },
      blockedExports: {},
      blockedUnits: 0,
    };
    s.supplyChain = {
      stockpile: { steel: 40 },
      totalProduced: { steel: 75 },
      dailyIn: { steel: 4 },
    };

    const kpis = computeSelfSufficiencyKpis(s);
    expect(kpis.bayUsed).toBe(30);
    expect(kpis.bayCapacity).toBe(CUSTOMS_BAY_CAPACITY);
    expect(kpis.bayRemaining).toBe(CUSTOMS_BAY_CAPACITY - 30);
    expect(kpis.bayUtilization).toBeCloseTo(30 / CUSTOMS_BAY_CAPACITY, 5);
    expect(kpis.bayCongested).toBe(false);

    expect(kpis.domesticUnits).toBe(75);
    expect(kpis.importedUnits).toBe(25);
    expect(kpis.selfSufficiencyRatio).toBeCloseTo(0.75, 5);

    expect(kpis.localCurrency).toBe(125000);
    expect(kpis.hardCurrency).toBe(4200);
  });
});
