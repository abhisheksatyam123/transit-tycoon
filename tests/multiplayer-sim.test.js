import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { serializeState } from '../js/simulation/save.js';
import { startLoop } from '../js/ui/loop.js';
import { flatGame } from './helpers.js';

describe('multiplayer simulation sync', () => {
  test('Co-op: two Game instances replaying identical executeCommand sequences match stateChecksum after 240 ticks', () => {
    const g1 = flatGame(101);
    const g2 = flatGame(101);
    expect(g1.stateChecksum()).toBe(g2.stateChecksum());

    const script = [
      { tick: 2, cmd: 'buildRoad', args: [10, 20, 26, 20] },
      { tick: 4, cmd: 'buildRoadStop', args: [12, 20, 'bus'] },
      { tick: 6, cmd: 'buildRoadStop', args: [24, 20, 'bus'] },
      { tick: 8, cmd: 'buildDepot', args: [16, 21, 'road', 1] },
      { tick: 10, cmd: 'borrow', args: [50000] },
      { tick: 15, cmd: 'placeSign', args: [18, 22, 'Co-op Hub'] },
      { tick: 20, cmd: 'repay', args: [20000] },
    ];

    for (let t = 0; t < 240; t++) {
      for (const item of script) {
        if (item.tick === t) {
          const r1 = g1.executeCommand(item.cmd, item.args, { companyId: null });
          const r2 = g2.executeCommand(item.cmd, item.args, { companyId: null });
          expect(r1.ok).toBe(true);
          expect(r2.ok).toBe(true);
        }
      }
      g1.step();
      g2.step();
    }

    expect(g1.state.tick).toBe(240);
    expect(g1.stateChecksum()).toBe(g2.stateChecksum());
    expect(g1.serialize()).toBe(g2.serialize());

    // Disallowed command is rejected
    const bad = g1.executeCommand('eval', ['1+1']);
    expect(bad.ok).toBe(false);
  });

  test('Competitive: two human companies execute interleaved commands and stay checksum-identical after 240 ticks', () => {
    const g1 = flatGame(202);
    const g2 = flatGame(202);

    const h1 = g1.createHumanCompany('Red Express', '#d9482b');
    const h2 = g2.createHumanCompany('Red Express', '#d9482b');
    expect(h1.id).toBe(h2.id);
    expect(h1.isHuman).toBe(true);
    h1.money = 500_000;
    h2.money = 500_000;

    const rivalId = h1.id;
    const cmds = [
      { tick: 2, companyId: null, cmd: 'buildRoad', args: [8, 18, 22, 18] },
      { tick: 3, companyId: rivalId, cmd: 'buildRoad', args: [8, 26, 22, 26] },
      { tick: 5, companyId: rivalId, cmd: 'buildDepot', args: [12, 27, 'road', 1] },
      { tick: 6, companyId: rivalId, cmd: 'borrow', args: [30000] },
      { tick: 7, companyId: rivalId, cmd: 'setLoanAutopay', args: [true] },
      { tick: 12, companyId: null, cmd: 'borrow', args: [40000] },
      { tick: 18, companyId: rivalId, cmd: 'repay', args: [10000] },
    ];

    for (let t = 0; t < 240; t++) {
      for (const c of cmds) {
        if (c.tick === t) {
          const r1 = g1.executeCommand(c.cmd, c.args, { companyId: c.companyId });
          const r2 = g2.executeCommand(c.cmd, c.args, { companyId: c.companyId });
          expect(r1.ok).toBe(true);
          expect(r2.ok).toBe(true);
        }
      }
      g1.step();
      g2.step();
    }

    // Verify separate ownership & finances
    expect(g1.state.company.loan).toBeGreaterThan(0);
    expect(h1.autopayLoan).toBe(true);
    expect(g1.state.depots.some((d) => d.ownerId === rivalId)).toBe(true);
    expect(g1.state.activeCompanyId).toBe(undefined);

    // Identical deterministic checksum & serialized state
    expect(g1.stateChecksum()).toBe(g2.stateChecksum());
    expect(g1.serialize()).toBe(g2.serialize());
  });

  test('isHuman rival skips AI loan management, vehicle selling, and route building in updateMonthly', () => {
    const g = flatGame(303);
    const human = g.createHumanCompany('Human Corp', '#3aa35a');
    human.money = 10_000; // below ROUTE_BUDGET (30,000), AI would auto-borrow 50,000
    const initialLoan = human.loan;

    g.stepDays(65); // cross at least 2 monthly boundaries

    // AI would have called manageLoan() and borrowed 50,000, or built routes
    expect(human.loan).toBe(initialLoan);
    expect(human.routes.length).toBe(0);
    expect(human.ledger.history.length).toBeGreaterThanOrEqual(2);
  });

  test('serializeState({ pack: true }) packs tiles and round-trips to identical checksum after 200 ticks', () => {
    const g1 = flatGame(404);
    g1.buildRoad(10, 20, 30, 20);
    g1.buildDepot(15, 21, 'road', 1);

    const unpacked = serializeState(g1.state);
    const packed = serializeState(g1.state, { pack: true });
    expect(packed.length).toBeLessThan(unpacked.length);
    expect(packed.includes('tiles-rle-v1')).toBe(true);
    expect(unpacked.includes('tiles-rle-v1')).toBe(false);

    const g2 = Game.deserialize(packed);
    expect(g2.stateChecksum()).toBe(g1.stateChecksum());

    for (let i = 0; i < 200; i++) {
      g1.step();
      g2.step();
    }
    expect(g2.stateChecksum()).toBe(g1.stateChecksum());
    expect(g2.serialize()).toBe(g1.serialize());
  });

  test('startLoop honors onBeforeStep(tick) and getMaxTick() hooks', () => {
    const g = flatGame(505);
    const seenTicks = [];
    let now = 0;
    let nextFrame = null;
    const loop = startLoop({
      getGame: () => g,
      getSpeed: () => 1,
      frame: () => {},
      onBeforeStep: (t) => seenTicks.push(t),
      getMaxTick: () => 5,
      now: () => now,
      raf: (fn) => { nextFrame = fn; },
    });

    // Advance 250ms -> would normally run 10 ticks at 40 TPS, but getMaxTick() caps at 5
    now = 250;
    nextFrame(now);
    loop.stop();

    expect(g.state.tick).toBe(5);
    expect(seenTicks).toEqual([0, 1, 2, 3, 4]);
  });
});
