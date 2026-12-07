/**
 * Persistent Simulation Thread Worker Host.
 * Owns a single live `Game` instance off the main render thread so fixed-timestep ticks
 * and commands execute without re-cloning world state, returning zero-copy typed-array
 * render snapshots (`{ snapshot, transfer }`).
 *
 * Supports:
 * - Direct synchronous in-process usage & unit testing via `createSimThreadHandler()`
 * - Browser Web Worker (`self.onmessage` / `self.postMessage`)
 * - Node.js / Bun `worker_threads` (`parentPort`)
 *
 * Safe to import in normal Node/browser main-thread contexts without side effects.
 */
import { Game } from '../simulation/game.js';
import { packRenderSnapshot, packSegmentSnapshot } from './simSnapshot.js';

const MAX_STEP_TICKS = 60;
const MIN_STEP_TICKS = 1;

/** Allowlisted public `Game` mutation/build/order commands runnable inside the Sim Worker. */
const ALLOWED_GAME_COMMANDS = new Set([
  'buildRail', 'buildRailPath', 'buildTwinRailPath',
  'buildRoad', 'buildRoadPath', 'buildRoadGrid',
  'buildTunnel', 'buildRoadTunnel', 'buildRoadBridge', 'buildLandBridge', 'buildViaduct', 'buildTram',
  'placeRctPiece', 'undoRctPiece', 'pasteBlueprint',
  'demolish', 'convertRail', 'convertRoad',
  'buildSignal', 'buildSignalRun', 'buildSignalSection', 'toggleOneWay', 'cycleSignalType', 'flipSignal', 'removeSignal', 'convertSignal',
  'terraform', 'water', 'foundTown', 'fundIndustry', 'buildHQ', 'buildObject',
  'buildRailStation', 'buildRoadStop', 'buildDepot', 'buildAirport', 'buildDock', 'buildShipDepot',
  'buyVehicle', 'startVehicle', 'stopVehicle', 'sellVehicle', 'setOrders', 'modifyOrder', 'skipToOrder', 'sendToDepot',
  'placeCityBuilding', 'demolishCityBuilding', 'paintZoneRect', 'undoLastBuild',
  'upgradeHighway', 'buildRoundabout', 'buildInterchange', 'buildRoundaboutSized', 'buildSpiralRoundabout',
  'buildCloverleafInterchange', 'buildTrumpetInterchange', 'adjustRoadLanes', 'addRoadLane', 'removeRoadLane',
  'setIntersectionControl', 'configureTrafficLight', 'syncTrafficLightCorridor', 'setKeepClear', 'setTurnRestriction',
  'selectResearch', 'unlockTech', 'autoSpaceLine', 'autoSpaceAllBunchedLines',
]);

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clampTicks(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < MIN_STEP_TICKS) return MIN_STEP_TICKS;
  if (n > MAX_STEP_TICKS) return MAX_STEP_TICKS;
  return n;
}

/**
 * Create a stateful, persistent simulation message handler owning a single `Game` instance.
 *
 * Supported message types (`msg.type` or `msg.task`):
 * - `'init'`: create a new `Game` via `Game.create({ seed, width, height, ... })` with optional
 *   `nationMode` and `frontier` flags; returns `{ id, ok, snapshot, transfer }`.
 * - `'step'`: advance `ticks` (`1..60`) on the persistent `Game`; returns `{ id, ok, snapshot, transfer, stepMs }`.
 * - `'cmd'`: execute an allowlisted simulation command (`startNationMode`, `startNationResearch`,
 *   `startNationConstruction`, `deliverNationMaterials`, `setSpeed`); returns `{ id, ok, result, snapshot, transfer }`.
 * - `'get_snapshot'`: pack and return the current `{ id, ok, snapshot, transfer }`.
 *
 * @returns {{
 *   handleMessage: (msg: object) => object,
 *   getGame: () => Game|null,
 *   reset: () => void,
 * }}
 */
export function createSimThreadHandler() {
  /** @type {Game|null} */
  let game = null;

  function requireGame() {
    if (!game) {
      throw new Error('Simulation worker is not initialized; send an "init" message first');
    }
    return game;
  }

  function dispatchCommand(activeGame, payload) {
    const cmdName = payload && (payload.name || payload.cmd);
    const args = payload && Array.isArray(payload.args) ? payload.args : null;

    switch (cmdName) {
      case 'startNationMode': {
        const opts = args ? (args[0] || {}) : (payload.opts || payload);
        return activeGame.startNationMode(opts);
      }
      case 'startNationResearch': {
        const techId = args ? args[0] : payload.techId;
        return activeGame.startNationResearch(techId);
      }
      case 'startNationConstruction': {
        if (args) {
          return activeGame.startNationConstruction(args[0], args[1], args[2], args[3]);
        }
        return activeGame.startNationConstruction(
          payload.buildingId,
          payload.x,
          payload.y,
          payload.opts || {}
        );
      }
      case 'deliverNationMaterials': {
        if (args) {
          return activeGame.deliverNationMaterials(args[0], args[1], args[2]);
        }
        return activeGame.deliverNationMaterials(
          payload.siteId,
          payload.resourceId,
          payload.qty
        );
      }
      case 'setSpeed': {
        const rawSpeed = args ? args[0] : payload.speed;
        const speed = typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
          ? Math.max(0, Math.min(16, rawSpeed))
          : 1;
        activeGame.state.speed = speed;
        return { ok: true, speed };
      }
      default: {
        if (ALLOWED_GAME_COMMANDS.has(cmdName) && typeof activeGame[cmdName] === 'function') {
          return activeGame[cmdName](...(args || []));
        }
        throw new Error(`Unsupported simulation command: ${String(cmdName)}`);
      }
    }
  }

  function buildSnapshotReply(activeGame, reqPayload) {
    const { snapshot, transfer } = packRenderSnapshot(activeGame.state);
    const money = activeGame.state?.company?.money;
    if (reqPayload && reqPayload.includeSegments) {
      const seg = packSegmentSnapshot(activeGame, reqPayload.cull || null);
      return {
        snapshot,
        segments: seg.segments,
        segmentCount: seg.segmentCount,
        money,
        transfer: [...transfer, ...seg.transfer],
      };
    }
    return { snapshot, money, transfer };
  }

  function handleMessage(msg) {
    const m = msg || {};
    const id = m.id;
    const type = m.type || m.task;
    const payload = m.payload && typeof m.payload === 'object' ? m.payload : m;

    try {
      switch (type) {
        case 'init': {
          const createOpts = {};
          if (payload.seed !== undefined) createOpts.seed = payload.seed;
          if (payload.width !== undefined) createOpts.width = payload.width;
          if (payload.height !== undefined) createOpts.height = payload.height;
          if (payload.startYear !== undefined) createOpts.startYear = payload.startYear;
          if (payload.scenario !== undefined) createOpts.scenario = payload.scenario;

          game = Game.create(createOpts);
          game.state.speed = typeof payload.speed === 'number' && Number.isFinite(payload.speed)
            ? Math.max(0, Math.min(16, payload.speed))
            : 1;

          if (payload.nationMode) {
            game.startNationMode({
              seed: payload.seed ?? game.state.seed,
              frontier: Boolean(payload.frontier),
            });
          }

          const { snapshot, transfer } = packRenderSnapshot(game.state);
          return { id, ok: true, snapshot, transfer };
        }

        case 'step': {
          const activeGame = requireGame();
          const ticks = clampTicks(payload.ticks ?? 1);
          const t0 = nowMs();
          for (let i = 0; i < ticks; i++) {
            activeGame.step();
          }
          const stepMs = nowMs() - t0;
          return { id, ok: true, stepMs, ...buildSnapshotReply(activeGame, payload) };
        }

        case 'cmd': {
          const activeGame = requireGame();
          const result = dispatchCommand(activeGame, payload);
          return { id, ok: true, result, ...buildSnapshotReply(activeGame, payload) };
        }

        case 'get_snapshot': {
          const activeGame = requireGame();
          return { id, ok: true, ...buildSnapshotReply(activeGame, payload) };
        }

        case 'serialize': {
          const activeGame = requireGame();
          return { id, ok: true, json: activeGame.serialize(), transfer: [] };
        }

        case 'load': {
          const rawJson = payload && (payload.json !== undefined ? payload.json : payload.state);
          if (rawJson === undefined || rawJson === null) {
            throw new Error('Missing save payload for load');
          }
          game = Game.deserialize(rawJson);
          const { snapshot, transfer } = packRenderSnapshot(game.state);
          return { id, ok: true, snapshot, transfer };
        }

        default:
          throw new Error(`Unknown simulation worker message type: ${String(type)}`);
      }
    } catch (err) {
      return {
        id,
        ok: false,
        error: err && err.message ? err.message : String(err),
        transfer: [],
      };
    }
  }

  return {
    handleMessage,
    getGame: () => game,
    reset: () => { game = null; },
  };
}

function bindSelfWorker() {
  const handler = createSimThreadHandler();
  self.onmessage = (event) => {
    const out = handler.handleMessage(event && event.data);
    const { transfer, ...response } = out;
    if (transfer && transfer.length > 0) {
      self.postMessage(response, transfer);
    } else {
      self.postMessage(response);
    }
  };
}

const isBrowserWorker =
  typeof self !== 'undefined' &&
  typeof self.postMessage === 'function' &&
  typeof window === 'undefined';

if (typeof process !== 'undefined' && process.versions && process.versions.node) {
  // Node.js / Bun worker_threads binding: ONLY attach when running inside a real worker thread.
  import('node:worker_threads')
    .then(({ isMainThread, parentPort }) => {
      if (isMainThread || !parentPort) return;
      const handler = createSimThreadHandler();
      parentPort.on('message', (data) => {
        const out = handler.handleMessage(data);
        const { transfer, ...response } = out;
        if (transfer && transfer.length > 0) {
          parentPort.postMessage(response, transfer);
        } else {
          parentPort.postMessage(response);
        }
      });
    })
    .catch(() => {
      if (isBrowserWorker) bindSelfWorker();
    });
} else if (isBrowserWorker) {
  bindSelfWorker();
}
