/** Dynamic City & Industry Contracts (contracts.js): offers, acceptance, delivery completion, expiry, determinism. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { noteContractDelivery, MAX_ACTIVE_CONTRACTS } from '../js/simulation/contracts.js';

describe('dynamic contracts', () => {
  test('disabled by default: state.contracts stays absent (lazy)', () => {
    const g = Game.create({ seed: 3, width: 48, height: 48, townCount: 4, industryCount: 6 });
    g.stepDays(95);
    expect(g.state.contracts).toBeUndefined();
    expect(g.listContracts().offers.length).toBe(0);
  });

  test('enabled: generates deterministic offers, accepts, tracks delivery progress, and pays reward', () => {
    const g = Game.create({ seed: 3, width: 48, height: 48, townCount: 4, industryCount: 6, settings: { contracts: true } });
    g.stepDays(125); // ~4 months
    const { offers } = g.listContracts();
    expect(offers.length).toBeGreaterThan(0);

    const cargoOffer = offers.find((o) => o.kind === 'cargo');
    expect(cargoOffer).toBeTruthy();

    const acc = g.acceptContract(cargoOffer.id);
    expect(acc.ok).toBe(true);
    expect(g.listContracts().active.length).toBe(1);

    // Simulate delivering the required cargo near the destination
    const moneyBefore = g.state.company.money;
    const dst = cargoOffer.dst.type === 'town'
      ? g.state.towns.find((t) => t.id === cargoOffer.dst.id)
      : g.state.industries.find((i) => i.id === cargoOffer.dst.id);
    const fakeStation = { x: dst.x, y: dst.y };

    noteContractDelivery(g.ctx, cargoOffer.cargoId, cargoOffer.target, fakeStation, null);
    expect(g.listContracts().active.length).toBe(0);
    expect(g.listContracts().completed).toBe(1);
    expect(g.state.company.money).toBeGreaterThan(moneyBefore);
  });

  test('save/load determinism matches bit-for-bit', () => {
    const g1 = Game.create({ seed: 9, width: 48, height: 48, townCount: 4, industryCount: 5, settings: { contracts: true, townTraffic: true } });
    g1.stepDays(65);
    const g2 = Game.deserialize(g1.serialize());
    g1.stepDays(65);
    g2.stepDays(65);
    expect(g1.serialize()).toBe(g2.serialize());
  });
});
