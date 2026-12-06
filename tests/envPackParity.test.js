import { test, expect } from 'bun:test';
import { packEnvInput, unpackEnvInput, computeEnvironmentBand, mergeEnvironmentBands } from '../js/workers/simKernels.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';
import { Game } from '../js/simulation/game.js';

// The worker pool sends packEnvInput() instead of full tile objects; results must stay byte-identical.
test('packed environment input gives byte-identical noise/pollution on a random world', async () => {
  const g = Game.create({ seed: 1 });
  const st = g.state;
  const p = packEnvInput(st);
  const H = st.map.height, bands = [];
  for (let y = 0; y < H; y += 40) bands.push(computeEnvironmentBand({ packed: p, y0: y, y1: Math.min(H - 1, y + 39) }));
  const m = mergeEnvironmentBands(st.map.width, H, bands), ref = computeEnvironmentMap(st);
  let diff = 0;
  for (let i = 0; i < ref.noise.length; i++) if (ref.noise[i] !== m.noise[i] || ref.pollution[i] !== m.pollution[i]) diff++;
  expect(diff).toBe(0);
  expect(m.maxNoise).toBe(ref.maxNoise);
  expect(m.maxPollution).toBe(ref.maxPollution);
}, 60000); // builds the random world

test('signature changes when an environment-relevant tile changes, not otherwise', async () => {
  const g = Game.create({ seed: 1 });
  const st = g.state;
  const a = packEnvInput(st).sig;
  expect(packEnvInput(st).sig).toBe(a);
  const i = st.map.tiles.findIndex((t) => t && !t.road && !t.rail && !t.building);
  st.map.tiles[i].road = 1;
  expect(packEnvInput(st).sig).not.toBe(a);
  delete st.map.tiles[i].road;
  expect(packEnvInput(st).sig).toBe(a);
  expect(unpackEnvInput(packEnvInput(st)).map.tiles.length).toBe(st.map.width * st.map.height);
}, 60000);
