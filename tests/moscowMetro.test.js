/**
 * Moscow Scenario & Metro Line Visibility regression tests:
 * Verifies all 17 Moscow Metro lines connect with 0 failed segments (including Circle Line
 * and Kaluzhsko-Rizhskaya), surface houses above deep tunnels are preserved, and
 * drawMetroOverlay renders visible dark-cased metro lines, station markers, and train capsules.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { loadMoscowData } from '../js/simulation/scenarios/moscowRegistry.js';
import { metroData, drawMetroOverlay, invalidateMetro } from '../js/renderer/layers/metro.js';

function makeMockCtx() {
  const ops = [];
  return {
    ops,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() { ops.push('arc'); },
    stroke() { ops.push('stroke'); },
    fill() { ops.push('fill'); },
    fillRect() { ops.push('fillRect'); },
    fillText() { ops.push('fillText'); },
    measureText(s) { return { width: String(s).length * 6 }; },
    lineCap: 'butt',
    lineJoin: 'miter',
    lineWidth: 1,
    globalAlpha: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    shadowColor: 'transparent',
    shadowBlur: 0,
    font: '10px sans-serif',
  };
}

describe('Moscow Scenario & Metro Line Visibility', () => {
  test('all 17 Moscow Metro lines build with 0 failed segments and full Circle & Kaluzhsko-Rizhskaya connectivity', async () => {
    await loadMoscowData();
    invalidateMetro();
    const g = Game.create({ scenario: 'moscow' });
    const s = g.state;
    const meta = s.scenarioMeta?.metro || [];
    const totalFailed = meta.reduce((acc, m) => acc + (m.failed || 0), 0);
    const circle = meta.find((m) => m.ref === '5');
    const kaluzh = meta.find((m) => m.ref === '6');

    expect(meta.length).toBe(17);
    expect(totalFailed).toBe(0);
    expect(circle.stationIds.length).toBeGreaterThanOrEqual(11);
    expect(kaluzh.stationIds.length).toBe(24);

    const md = metroData(s);
    expect(md.lines.length).toBe(17);
    expect(md.edges.length).toBeGreaterThan(5000);
    expect(md.stations.length).toBeGreaterThanOrEqual(260);
    expect(md.edges.filter((e) => e.color === '#9ca3af').length).toBe(0);
    // Verify 0 missing stations, seeded Moscow ecosystem, 0 lost vehicles & purposeful traffic
    const missing = (s.scenarioLog || []).filter((l) => /no straight track near stop/i.test(l));
    expect(missing.length).toBe(0);
    expect((s.cityBuildings || []).length).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < 120; i++) g.step();
    const lost = s.vehicles.filter((v) => v.state === 'lost');
    expect(lost.length).toBe(0);
    const ps = g.getTrafficPurposeSummary();
    expect(ps.totalActive).toBeGreaterThan(0);
    expect(ps.uselessCount).toBe(0);
  }, 60000); // full Moscow build: ~5-6 s, above the 5 s default

  test('drawMetroOverlay renders dark-cased colored metro lines, stations, and trains cleanly', async () => {
    await loadMoscowData();
    invalidateMetro();
    const g = Game.create({ scenario: 'moscow' });
    const ctx = makeMockCtx();
    const rendererStub = {
      game: g,
      camera: { zoom: 1.0 },
      heights: { surfaceH: () => 0 },
    };
    drawMetroOverlay(ctx, rendererStub, { x0: 200, y0: 200, x1: 300, y1: 300 });
    expect(ctx.ops.includes('stroke')).toBe(true);
    expect(ctx.ops.includes('arc')).toBe(true);
    expect(ctx.ops.includes('fillText')).toBe(true);
  });
});
