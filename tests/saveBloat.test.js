import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { flatGame } from './helpers.js';

/** Flat game with a built road, stepped a while, so the save has real content. */
function sampleGame(seed = 4) {
  const g = flatGame(seed);
  g.buildRoad(10, 20, 40, 20);
  return g;
}

describe('classic save carries no removed traffic state', () => {
  test('a classic save contains no traffic or per-tick scratch keys', () => {
    const g = sampleGame();
    for (let i = 0; i < 200; i++) g.step();
    const json = g.serialize();
    expect(json.includes('"_key"')).toBe(false);
    expect(json.includes('"_ahead"')).toBe(false);
    expect(json.includes('"traffic"')).toBe(false);
    expect(g.state.traffic).toBeUndefined();
  });

  test('round-trip continuation matches the uninterrupted game (300 ticks)', () => {
    const g = sampleGame(5);
    for (let i = 0; i < 120; i++) g.step();
    const g2 = Game.deserialize(g.serialize());
    for (let i = 0; i < 300; i++) { g.step(); g2.step(); }
    expect(JSON.stringify(g2.state.vehicles)).toBe(JSON.stringify(g.state.vehicles));
    expect(g2.serialize()).toBe(g.serialize());
  }, 20000);

  test('an old save containing removed traffic fields still loads and continues', () => {
    const g = sampleGame(6);
    for (let i = 0; i < 120; i++) g.step();
    // a pre-removal save: state.traffic with cars carrying _key/_ahead scratch fields
    const old = JSON.parse(g.serialize());
    old.traffic = { cars: [{ id: 900, townId: 0, path: [], i: 0, t: 0, speed: 0.06, wait: 0, born: 0, kind: 'car', color: 0, _key: 'x', _ahead: null }], nextCarId: 1000 };
    const g2 = Game.deserialize(JSON.stringify(old));
    for (let i = 0; i < 300; i++) g2.step();
    expect(g2.state.traffic).toBeUndefined();
    for (let i = 0; i < 300; i++) g.step();
    expect(g2.serialize()).toBe(g.serialize());
  }, 20000);
});
