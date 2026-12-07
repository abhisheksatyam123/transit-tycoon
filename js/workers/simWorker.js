/**
 * ES-module Web Worker script for parallel city simulation tasks.
 * Supports browser Web Workers (`self.onmessage` / `self.postMessage`) and
 * Node `worker_threads` (`parentPort`) seamlessly.
 */
import { computeEnvironmentBand, evaluateTownEnvBatch, solveRouteBatch } from './simKernels.js';
import { computeDepositBandKernel, computeLogisticsMatchKernel, computeWorkforceCatchmentKernel } from './nationKernels.js';

/** Per-worker cached navigation graph (avoids re-cloning typed arrays when roads/rails haven't changed). */
let cachedNavGraph = null;

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** Epoch ms (shared clock between threads: timeOrigin differs per thread, epoch does not). */
function epochMs() {
  return typeof performance !== 'undefined' && performance.timeOrigin ? performance.timeOrigin + performance.now() : Date.now();
}

/** Execute a single worker message and return `{ response, transfer }`. */
function handleMessage(msg) {
  const recvAt = epochMs();
  const { id, task, payload } = msg || {};
  const t0 = nowMs();
  try {
    let result;
    const transfer = [];

    switch (task) {
      case 'ping':
        result = { pong: true, ts: Date.now() };
        break;

      case 'environment_band': {
        result = computeEnvironmentBand(payload);
        if (result.noiseSlice && result.noiseSlice.buffer instanceof ArrayBuffer) {
          transfer.push(result.noiseSlice.buffer);
        }
        if (
          result.pollutionSlice &&
          result.pollutionSlice.buffer instanceof ArrayBuffer &&
          result.pollutionSlice.buffer !== result.noiseSlice?.buffer
        ) {
          transfer.push(result.pollutionSlice.buffer);
        }
        break;
      }

      case 'town_env_batch':
        result = evaluateTownEnvBatch(payload);
        break;

      case 'route_batch': {
        if (payload && payload.graph) {
          cachedNavGraph = payload.graph;
        }
        const graph = (payload && payload.graph) || cachedNavGraph;
        result = solveRouteBatch({ graph, requests: (payload && payload.requests) || [] });
        break;
      }

      case 'nation_deposit_band': {
        result = computeDepositBandKernel(payload);
        if (result.depositTypes && result.depositTypes.buffer instanceof ArrayBuffer) {
          transfer.push(result.depositTypes.buffer);
        }
        if (
          result.richness &&
          result.richness.buffer instanceof ArrayBuffer &&
          result.richness.buffer !== result.depositTypes?.buffer
        ) {
          transfer.push(result.richness.buffer);
        }
        break;
      }

      case 'nation_logistics_match': {
        result = computeLogisticsMatchKernel(payload);
        if (result.assignedSource && result.assignedSource.buffer instanceof ArrayBuffer) {
          transfer.push(result.assignedSource.buffer);
        }
        if (
          result.distances &&
          result.distances.buffer instanceof ArrayBuffer &&
          result.distances.buffer !== result.assignedSource?.buffer
        ) {
          transfer.push(result.distances.buffer);
        }
        break;
      }

      case 'nation_workforce_catchment': {
        result = computeWorkforceCatchmentKernel(payload);
        if (result.reachableWorkers && result.reachableWorkers.buffer instanceof ArrayBuffer) {
          transfer.push(result.reachableWorkers.buffer);
        }
        if (
          result.avgCommute &&
          result.avgCommute.buffer instanceof ArrayBuffer &&
          result.avgCommute.buffer !== result.reachableWorkers?.buffer
        ) {
          transfer.push(result.avgCommute.buffer);
        }
        break;
      }

      default:
        throw new Error(`Unknown simulation worker task: ${String(task)}`);
    }

    const durationMs = nowMs() - t0;
    return {
      response: { id, ok: true, result, durationMs, recvAt, doneAt: epochMs() },
      transfer,
    };
  } catch (err) {
    const durationMs = nowMs() - t0;
    return {
      response: {
        id,
        ok: false,
        error: err && err.message ? err.message : String(err),
        durationMs,
      },
      transfer: [],
    };
  }
}

function bindSelf() {
  self.onmessage = (event) => {
    const { response, transfer } = handleMessage(event && event.data);
    if (transfer.length > 0) {
      self.postMessage(response, transfer);
    } else {
      self.postMessage(response);
    }
  };
}

const hasSelf = typeof self !== 'undefined' && typeof self.postMessage === 'function';

if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  // Node.js / Bun worker_threads binding (loaded dynamically so browsers never touch node: specifiers).
  // Bun also defines `self` inside worker_threads workers, but only parentPort reaches a
  // node:worker_threads parent, so parentPort wins whenever it exists.
  import('node:worker_threads').then(({ parentPort }) => {
    if (!parentPort) {
      if (hasSelf) bindSelf();
      return;
    }
    parentPort.on('message', (data) => {
      const { response, transfer } = handleMessage(data);
      if (transfer.length > 0) {
        parentPort.postMessage(response, transfer);
      } else {
        parentPort.postMessage(response);
      }
    });
  }).catch(() => { if (hasSelf) bindSelf(); });
} else if (hasSelf) {
  // Browser Web Worker binding
  bindSelf();
}
