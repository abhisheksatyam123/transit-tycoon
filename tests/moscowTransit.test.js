import '../js/simulation/scenarios/moscowData.js'; // registers the Moscow data (Node: no dynamic import)
import { test, expect, describe, beforeAll } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { getSetting } from '../js/simulation/settings.js';
import { isSnapshotRequest } from '../js/ui/scenarioSnapshot.js';

const SLOW = 240000;
let game;

// Moscow 'public transport only' variant: same real map, buses only (no private cars, metro or trams).
beforeAll(() => {
  game = Game.create({ scenario: 'moscow', seed: 1, variant: 'transit' });
}, SLOW);

const vehicles = () => Object.values(game.state.vehicles || {});

describe('Moscow public-transport-only variant', () => {
  test('state is the Moscow scenario with the transit variant', () => {
    expect(game.state.scenario).toBe('moscow');
    expect(game.state.scenarioVariant).toBe('transit');
  }, SLOW);

  test('no metro: no vehicle on a metro line and no metro lines', () => {
    expect(vehicles().filter((v) => v.metroLine != null).length).toBe(0);
    expect(game.state.metro.lines.length).toBe(0);
  }, SLOW);

  test('buses exist (at least 20 road vehicles at day 0)', () => {
    const buses = vehicles().filter((v) => v.kind === 'road');
    expect(buses.length).toBeGreaterThanOrEqual(20);
  }, SLOW);

  test('car-only systems are removed; contracts and city events stay on', () => {
    // private-car simulation was deleted: its settings no longer exist
    expect(getSetting(game.state, 'townTraffic')).toBeUndefined();
    expect(getSetting(game.state, 'rushHourTraffic')).toBeUndefined();
    expect(getSetting(game.state, 'trafficEnvironment')).toBeUndefined();
    expect(game.state.traffic).toBeUndefined();
    expect(getSetting(game.state, 'contracts')).toBe(true);
    expect(getSetting(game.state, 'cityEvents')).toBe(true);
  }, SLOW);

  test('no private cars exist over 10 game days (no traffic state is ever created)', () => {
    for (let i = 0; i < 10 * 96; i++) game.step();
    expect(game.state.traffic).toBeUndefined();
    expect(vehicles().filter((v) => v.kind === 'road').length).toBeGreaterThanOrEqual(20);
  }, SLOW);

  test('tram track and tram stop builds are refused', () => {
    const t = game.buildTram(100, 100, 104, 100);
    expect(t.ok).toBe(false);
    expect(t.error).toBe('Trams are disabled in this scenario');
    const s = game.buildRoadStop(100, 100, 'tram');
    expect(s.ok).toBe(false);
    expect(s.error).toBe('Trams are disabled in this scenario');
  });

  test('save/load round trip keeps the variant', () => {
    const back = Game.deserialize(game.serialize());
    expect(back.state.scenario).toBe('moscow');
    expect(back.state.scenarioVariant).toBe('transit');
    expect(back.state.metro.lines.length).toBe(0);
  }, SLOW);

  test('the variant request never uses the day-0 snapshot', () => {
    expect(isSnapshotRequest({ scenario: 'moscow', seed: 1, variant: 'transit' })).toBe(false);
    expect(isSnapshotRequest({ scenario: 'moscow', seed: 1 })).toBe(true);
  });
});
