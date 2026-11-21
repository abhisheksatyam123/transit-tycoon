/**
 * Purposeful Traffic Economy tests:
 * Verifies ZERO useless traffic — every vehicle has an explicit purpose, real road-bound
 * supply trucks deliver real cargo on arrival, student trips add RP, and jammed trips
 * record aborted losses without rewards.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { setSetting } from '../js/simulation/settings.js';
import { TRAFFIC_PURPOSES, TRAFFIC_PURPOSE_BY_ID } from '../js/config/trafficPurposes.js';
import { applyPurposefulTripOutcome, getTrafficPurposeSummary } from '../js/simulation/purposefulTraffic.js';
import { ensureResearchState } from '../js/simulation/techTree.js';

describe('Purposeful Traffic Economy (Zero Useless Traffic)', () => {
  test('every spawned vehicle on the road has an explicit valid purpose (uselessCount === 0)', () => {
    const g = Game.create({ seed: 4242, width: 64, height: 64 });
    setSetting(g.state, 'townTraffic', true);
    for (let i = 0; i < 400; i++) g.step();

    const summary = g.getTrafficPurposeSummary();
    expect(summary.totalActive).toBeGreaterThan(0);
    expect(summary.uselessCount).toBe(0);
    for (const c of g.state.traffic.cars) {
      expect(TRAFFIC_PURPOSE_BY_ID[c.purpose]).toBeDefined();
    }
    const totalCompleted = summary.rows.reduce((s, r) => s + r.completed, 0);
    expect(totalCompleted).toBeGreaterThan(0);
  });

  test('freight_supply arrival delivers real cargo to stockpile and credits revenue; aborted grants nothing', () => {
    const g = Game.create({ seed: 101, width: 48, height: 48 });
    setSetting(g.state, 'townTraffic', true);
    g.step(); // initialize traffic
    g.state.cityBuildings = [{ id: 1, buildingId: 'steel_mill', stage: 3 }];
    const moneyBefore = g.state.company.money;

    // Completed freight truck delivering 3 iron_ore
    applyPurposefulTripOutcome(g.state, g.state.traffic, {
      id: 99, purpose: 'freight_supply', kind: 'truck', cargoId: 'iron_ore', cargoQty: 3,
    }, true);

    expect(g.state.supplyChain.stockpile.iron_ore).toBe(3);
    expect(g.state.company.money).toBe(moneyBefore + 45);
    expect(g.state.traffic.purposeStats.freight_supply.completed).toBe(1);
    expect(g.state.traffic.purposeStats.freight_supply.cargoDelivered).toBe(3);

    // Aborted truck delivers 0 cargo and 0 money
    const moneyMid = g.state.company.money;
    applyPurposefulTripOutcome(g.state, g.state.traffic, {
      id: 100, purpose: 'freight_supply', kind: 'truck', cargoId: 'iron_ore', cargoQty: 3,
    }, false);
    expect(g.state.supplyChain.stockpile.iron_ore).toBe(3);
    expect(g.state.company.money).toBe(moneyMid);
    expect(g.state.traffic.purposeStats.freight_supply.aborted).toBe(1);
  });

  test('education trips earn bonus research points directly on arrival', () => {
    const g = Game.create({ seed: 202, width: 48, height: 48 });
    setSetting(g.state, 'townTraffic', true);
    g.step();
    const res = ensureResearchState(g.state);
    const rpBefore = res.points;

    applyPurposefulTripOutcome(g.state, g.state.traffic, {
      id: 77, purpose: 'education', kind: 'car',
    }, true);

    expect(res.points).toBeCloseTo(rpBefore + 0.25, 5);
    expect(g.state.traffic.purposeStats.education.rpEarned).toBeCloseTo(0.25, 5);
  });

  test('connected mine and steel mill spawn real road-bound freight_supply trucks', () => {
    const g = Game.create({ seed: 4242, width: 64, height: 64 });
    setSetting(g.state, 'townTraffic', true);
    g.state.company.money = 5000000;
    const map = g.state.map;
    let spot = null;
    for (let y = 5; y < map.height - 10 && !spot; y++) {
      for (let x = 5; x < map.width - 12 && !spot; x++) {
        let ok = true;
        for (let dy = 0; dy < 6 && ok; dy++) for (let dx = 0; dx < 10 && ok; dx++) {
          const t = map.tiles[(y + dy) * map.width + (x + dx)];
          if (!t || t.terrain === 'water' || t.building || t.road || t.rail || t.object) ok = false;
        }
        if (ok) spot = { x, y };
      }
    }
    const h0 = map.tiles[spot.y * map.width + spot.x].height;
    for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 10; dx++) map.tiles[(spot.y + dy) * map.width + (spot.x + dx)].height = h0;
    g.buildRoad(spot.x, spot.y, spot.x + 8, spot.y);
    g.placeCityBuilding('iron_mine', spot.x, spot.y + 1, 0);
    g.placeCityBuilding('steel_mill', spot.x + 4, spot.y + 1, 0);

    for (let i = 0; i < 400; i++) g.step();
    const summary = getTrafficPurposeSummary(g.state);
    const freightRow = summary.rows.find((r) => r.id === 'freight_supply');
    expect(summary.uselessCount).toBe(0);
    expect(freightRow.active + freightRow.completed).toBeGreaterThan(0);
  });

  test('catalog defines all 6 purposeful traffic categories', () => {
    expect(TRAFFIC_PURPOSES.length).toBe(6);
  });
});
