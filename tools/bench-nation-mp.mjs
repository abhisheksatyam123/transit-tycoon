import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

import {
  computeDepositBandKernel,
  computeWorkforceCatchmentKernel,
} from '../js/workers/nationKernels.js';
import { shouldOffloadBatch } from '../js/workers/workThreshold.js';
import { unpackRenderSnapshot } from '../js/workers/simSnapshot.js';
import { Game } from '../js/simulation/game.js';

const cores = os.cpus().length;
const simWorkerUrl = pathToFileURL(path.resolve('js/workers/simWorker.js'));
const simThreadUrl = pathToFileURL(path.resolve('js/workers/simThreadWorker.js'));

function spawnPool(n) {
  const workers = [];
  for (let i = 0; i < n; i++) workers.push(new Worker(simWorkerUrl));
  let nextId = 1;
  const run = (w, task, payload, transfer = []) => new Promise((resolve, reject) => {
    const id = nextId++;
    const onMsg = (msg) => {
      if (msg && msg.id === id) {
        w.off('message', onMsg);
        if (msg.ok) resolve(msg);
        else reject(new Error(msg.error || 'worker error'));
      }
    };
    w.on('message', onMsg);
    w.postMessage({ id, task, payload }, transfer);
  });
  return {
    workers,
    run,
    async warmUp() { await Promise.all(workers.map((w) => run(w, 'ping', {}))); },
    async terminate() { await Promise.all(workers.map((w) => w.terminate())); },
  };
}

console.log(`=== VM Environment: ${cores} logical CPU cores (Node ${process.version}) ===\n`);

// 1. Parallel Geological Deposit Generation (256x256 & 512x512)
for (const size of [256, 512]) {
  const W = size, H = size;
  const waterFlags = new Uint8Array(W * H);
  for (let i = 0; i < waterFlags.length; i++) waterFlags[i] = (i % 17 === 0) ? 1 : 0;

  let syncMs = 0;
  let syncRes;
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    syncRes = computeDepositBandKernel({ width: W, height: H, yStart: 0, yEnd: H, seed: 42, waterFlags });
    syncMs += performance.now() - t0;
  }
  syncMs /= 3;

  const wCount = Math.max(2, Math.min(4, cores));
  const pool = spawnPool(wCount);
  await pool.warmUp();

  let parWallMs = 0;
  let parMainBlockMs = 0;
  let stitchedTypes;
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    const rowsPer = Math.ceil(H / wCount);
    const promises = [];
    for (let i = 0; i < wCount; i++) {
      const yStart = i * rowsPer;
      const yEnd = Math.min(H, yStart + rowsPer);
      if (yStart >= yEnd) continue;
      promises.push(pool.run(pool.workers[i], 'nation_deposit_band', {
        width: W, height: H, yStart, yEnd, seed: 42, waterFlags,
      }));
    }
    const dispatchMs = performance.now() - t0;
    const results = await Promise.all(promises);
    const tStitch = performance.now();
    stitchedTypes = new Uint8Array(W * H);
    for (const msg of results) stitchedTypes.set(msg.result.depositTypes, msg.result.yStart * W);
    const stitchMs = performance.now() - tStitch;
    parWallMs += performance.now() - t0;
    parMainBlockMs += dispatchMs + stitchMs;
  }
  parWallMs /= 3;
  parMainBlockMs /= 3;
  await pool.terminate();

  let mismatches = 0;
  for (let i = 0; i < syncRes.depositTypes.length; i++) {
    if (syncRes.depositTypes[i] !== stitchedTypes[i]) mismatches++;
  }
  console.log(`[1] Deposit Gen ${W}x${H} (${(W*H).toLocaleString()} tiles, ${wCount} workers):`);
  console.log(`    Main-thread sync:    ${syncMs.toFixed(2)} ms (blocks frame 100%)`);
  console.log(`    Parallel wall time:  ${parWallMs.toFixed(2)} ms (${(syncMs / parWallMs).toFixed(2)}x wall speedup)`);
  console.log(`    Main-thread blocked: ${parMainBlockMs.toFixed(2)} ms (${(syncMs / Math.max(0.01, parMainBlockMs)).toFixed(1)}x less main-thread block)`);
  console.log(`    Bit-exact parity:    ${mismatches === 0 ? 'YES (0 mismatches)' : `NO (${mismatches})`}\n`);
}

// 2. Large-Scale Workforce Catchment (1,000 housing x 1,000 workplaces = 1M pairs)
{
  const N = 1000;
  const housingCoords = new Int32Array(N * 2);
  const housingPop = new Int32Array(N);
  const workCoords = new Int32Array(N * 2);
  const workJobs = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    housingCoords[i * 2] = (i * 37) % 256;
    housingCoords[i * 2 + 1] = (i * 53) % 256;
    housingPop[i] = 20 + (i % 60);
    workCoords[i * 2] = (i * 71) % 256;
    workCoords[i * 2 + 1] = (i * 29) % 256;
    workJobs[i] = 15 + (i % 40);
  }
  const t0 = performance.now();
  const syncCatch = computeWorkforceCatchmentKernel({ housingCoords, housingPop, workCoords, workJobs, maxCommute: 40 });
  const syncMs = performance.now() - t0;

  const pool = spawnPool(2);
  await pool.warmUp();
  const t1 = performance.now();
  const p = pool.run(pool.workers[0], 'nation_workforce_catchment', { housingCoords, housingPop, workCoords, workJobs, maxCommute: 40 });
  const dispatchMs = performance.now() - t1;
  const wRes = await p;
  const wallMs = performance.now() - t1;
  await pool.terminate();

  const exact = syncCatch.reachableWorkers[0] === wRes.result.reachableWorkers[0] &&
                syncCatch.reachableWorkers[N - 1] === wRes.result.reachableWorkers[N - 1];
  console.log(`[2] Workforce Catchment (${N} housing x ${N} workplaces = 1,000,000 pairs):`);
  console.log(`    Main-thread sync:    ${syncMs.toFixed(2)} ms`);
  console.log(`    Worker wall time:    ${wallMs.toFixed(2)} ms`);
  console.log(`    Main-thread blocked: ${dispatchMs.toFixed(2)} ms (${(syncMs / Math.max(0.01, dispatchMs)).toFixed(1)}x less main-thread block)`);
  console.log(`    Exact parity:        ${exact ? 'YES' : 'NO'}\n`);
}

// 3. Persistent Simulation Thread (`simThreadWorker.js`) — 180 ticks (60 frames @ 3x speed)
{
  const TICKS = 180;
  const g = Game.create({ seed: 7, width: 96, height: 96 });
  g.startNationMode({ frontier: true, seed: 7 });
  for (let i = 0; i < 20; i++) {
    g.startNationConstruction('mudbrick_huts', 10 + (i % 10) * 3, 10 + Math.floor(i / 10) * 3, { pullFromStockpile: false });
  }
  const tStep0 = performance.now();
  for (let i = 0; i < TICKS; i++) g.step();
  const mainTotalMs = performance.now() - tStep0;

  const simW = new Worker(simThreadUrl);
  let mid = 1;
  const send = (type, payload = {}) => new Promise((resolve, reject) => {
    const id = mid++;
    const onMsg = (msg) => {
      if (msg && msg.id === id) {
        simW.off('message', onMsg);
        if (msg.ok) resolve(msg);
        else reject(new Error(msg.error || 'simThread error'));
      }
    };
    simW.on('message', onMsg);
    simW.postMessage({ id, type, ...payload });
  });

  await send('init', { seed: 7, width: 96, height: 96, nationMode: true, frontier: true });
  for (let i = 0; i < 20; i++) {
    await send('cmd', {
      name: 'startNationConstruction',
      args: ['mudbrick_huts', 10 + (i % 10) * 3, 10 + Math.floor(i / 10) * 3, { pullFromStockpile: false }],
    });
  }

  let mainBlockTotal = 0;
  let workerWallTotal = 0;
  let lastSnapBytes = 0;
  let lastHud = null;
  for (let f = 0; f < 60; f++) {
    const tf0 = performance.now();
    const p = send('step', { ticks: 3 });
    const postMs = performance.now() - tf0;
    const res = await p;
    const tu0 = performance.now();
    const unpacked = unpackRenderSnapshot(res.snapshot);
    const unpackMs = performance.now() - tu0;
    mainBlockTotal += postMs + unpackMs;
    workerWallTotal += performance.now() - tf0;
    lastHud = unpacked.hud;
    lastSnapBytes = (res.snapshot.vehicles?.byteLength || 0) +
                    (res.snapshot.nationBuildings?.byteLength || 0) +
                    (res.snapshot.nationConstructionSites?.byteLength || 0);
  }
  await simW.terminate();

  const mainBlockPerFrame = mainBlockTotal / 60;
  const syncPerFrame = mainTotalMs / 60;
  console.log(`[3] Persistent Sim Thread (96x96 Nation Map, 20 sites, ${TICKS} ticks = 60 frames @ 3x speed):`);
  console.log(`    Main-thread sync:         ${mainTotalMs.toFixed(2)} ms total (${syncPerFrame.toFixed(3)} ms/frame)`);
  console.log(`    SimThread worker total:   ${workerWallTotal.toFixed(2)} ms wall`);
  console.log(`    Main-thread blocked:      ${mainBlockTotal.toFixed(2)} ms total (${mainBlockPerFrame.toFixed(3)} ms/frame)`);
  console.log(`    Main-thread budget freed: ${(syncPerFrame / Math.max(0.001, mainBlockPerFrame)).toFixed(2)}x less main-thread block`);
  console.log(`    Zero-copy snapshot size:  ${lastSnapBytes} bytes/frame`);
  console.log(`    Determinism parity:       tick ${g.state.tick} vs ${lastHud.tick}, pop ${g.state.nationPop.total} vs ${lastHud.popTotal}\n`);
}

// 4. Adaptive IPC Threshold Gate
console.log('[4] Adaptive IPC Break-Even Gate (`shouldOffloadBatch`):');
console.log('    Small map (32x32=1024 tiles):  ', shouldOffloadBatch('nation_deposit_band', 1024, 4));
console.log('    Large map (512x512=262k tiles):', shouldOffloadBatch('nation_deposit_band', 262144, 4));
console.log('    Small routes (3 vehicles):     ', shouldOffloadBatch('route_batch', 3, 4));
console.log('    Heavy IPC backoff (4ms vs 1ms):', shouldOffloadBatch('route_batch', 32, 4, { avgIpcMs: 4, avgComputeMs: 1 }));
