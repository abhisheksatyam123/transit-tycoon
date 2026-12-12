# Multi-Threading Architecture Specification

## 1. Current Threading Model

Transit Tycoon executes authoritative per-tick kinematics (`game.step()` via `js/ui/loop.js`) on the main thread to preserve byte-identical OpenLoco/Classic determinism (`tools/world-hash.js`), while offloading heavy compute, mesh baking, and save compression to **four lazily-spawned Web Worker subsystems**.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ MAIN THREAD (UI + Input + Camera + Renderer + Authoritative Kinematics)      │
│  • Fixed-step simulation loop (`js/ui/loop.js`)                              │
│  • Deterministic vehicle motion, signal reservations, cargo/station queues   │
│  • Routes background work cleanly between `simPool` (K = 0) and              │
│    `simWorkerPool` (K > 0) with zero duplicate packing                       │
└──┬──────────────────────┬─────────────────────────┬──────────────────────┬───┘
   │ K = 0 (default)      │ K > 0 (opt-in horizon)  │ WebGPU/WebGL chunks  │ Save I/O
   ▼                      ▼                         ▼                      ▼
┌──────────────────────┐ ┌────────────────────────┐ ┌────────────────────┐ ┌─────────────────┐
│ `simPool` (lazy)     │ │ `simWorkerPool` (lazy) │ │ `MeshPool` (lazy)  │ │ `saveWorker`    │
│ `js/workers/         │ │ `js/workers/           │ │ `js/gpu/worker/    │ │ (lazy, 1 worker)│
│  simPool.js` +       │ │  simWorkerPool.js`     │ │  pool.ts` +        │ │ `js/ui/         │
│  `simWorker.js`      │ │ • `econWorker.js` (1)  │ │  `meshWorker.ts`   │ │  saveWorker.js` │
│ • 2 workers default  │ │ • `spatialWorker.js`(1)│ │ • clamp(hc-2, 1..4)│ │ • Streamed JSON │
│   (resizable 1–8)    │ │ • `pathWorker.js` (1–2)│ │ • Off-thread chunk │ │   + LZ compress │
│ • Env bands, town    │ │ • Fixed-horizon T+K    │ │   geometry baking  │ │   via `storage` │
│   env, A* prefetch   │ │ • FNV-1a dirty cache   │ │ • Instantiated on  │ │   on first save │
│ • Adaptive IPC gate  │ │ • Sync fallback if late│ │   first GPU chunk  │ └─────────────────┘
│   (`workThreshold`)  │ └────────────────────────┘ └────────────────────┘
└──────────────────────┘
```

### Boot Cost & Lazy Spawning

All four worker pools use **lazy spawning** so initial page boot starts with **zero** idle background Web Workers in the default Classic / City / Nation configuration (`asyncWorkerHorizon === 0`):

1. **`app.simPool` (`js/workers/simPool.js`, `lazy: true`, `workerCount: 2`):**
   - Constructed in `js/main.js` with `mode: 'idle'` and `workersActive === 0`.
   - Orchestrated by `js/simulation/workerOffload.js` when `asyncWorkerHorizon === 0`.
   - Each batch method (`computeEnvironmentPacked`, `computeRoutesParallel`, `evaluateTownsParallel`) first checks `shouldOffloadBatch()` (`js/workers/workThreshold.js`). Small batches below IPC break-even (`< 4096` tiles for env bands, `< 6` requests for route batches, `< 8` towns for town reports) run synchronously without spawning any workers.
   - Workers (`js/workers/simWorker.js`) are spawned lazily on the first batch that passes the offload threshold (or explicit `dispatch()`), and gracefully degrade to `'fallback'` if Web Workers are unavailable or fail to load.

2. **`app.simWorkerPool` (`js/workers/simWorkerPool.js`, `lazy: true`, 3 roles):**
   - Constructed in `js/main.js` with `horizon: initHorizon` (`game.state.settings.asyncWorkerHorizon ?? 0`) and `lazy: true`.
   - When `horizon === 0` (Classic / City / Nation default), zero workers are spawned (`mode: 'idle'`, `workersActive === 0`) and `tickMultiCoreWorkers()` (`js/simulation/tick.js`) returns `null` immediately with zero allocations or state mutations.
   - When `setConfig({ horizon: K })` sets `K > 0` (via the Parallel City Workers window `js/ui/windows/simWorkers.js`, settings, or loading a save in `app.setGame`), the pool lazily spawns its role workers:
     - `ROLE_ECON` (`econWorker.js`): `1` worker — 24-tick staggered economy phases (`tick % 24 === 0, 6, 12, 18`: `power_water`, `supply_waste`, `distribution_plan`, `workforce_population`).
     - `ROLE_SPATIAL` (`spatialWorker.js`): `1` worker — 20-tick cadence (`tick % 20 === 0` `env_grid`, `tick % 20 === 10` `diagnostics`).
     - `ROLE_PATH` (`pathWorker.js`): `1` worker (`2` when `navigator.hardwareConcurrency >= 6`) — 10-tick batch cadence (`tick % 10 === 5` `path_batch`).
   - When `setConfig({ horizon: 0 })` disables async horizon mode (or `app.setGame` switches to a `horizon === 0` game), the pool resets pending jobs/caches and terminates the idle role workers back to `mode: 'idle'` (`workersActive === 0`).
   - When `horizon > 0`, `workerOffload.step()` skips duplicate `simPool` env/route packing and reads `state._workerCommits.spatial.env_grid` directly.

3. **GPU Chunk `MeshPool` (`js/gpu/worker/pool.ts`, `js/gpu/worker/meshWorker.ts`):**
   - Lazily created on demand inside `ChunkManager.getPool()` (`js/gpu/ChunkManager.ts`) when the GPU renderer builds terrain/static chunk meshes.
   - Auto-sized to `clamp(hardwareConcurrency - 2, 1, 4)` workers; falls back to synchronous chunk building when `Worker` is unavailable.

4. **Save Compression Worker (`js/ui/saveWorker.js`):**
   - Lazily created inside `js/ui/storage.js` on the first save operation.
   - Streams serialized chunks (`begin` -> `chunk` -> `end`) and runs LZ compression (`js/ui/lz.js`) off the main thread.

---

## 2. Determinism, Caching & Resilience Rules

1. **Fixed-Horizon Deterministic Commit (`T -> T + K`):**
   - Every job scheduled on `MultiCoreSimWorkerPool` at `dispatchTick = T` commits strictly at `commitTick = T + K` in ascending `jobId` order inside `drainReadyCommits(state.tick)`.
   - If a worker reply has not arrived by `commitTick`, the pool executes the identical pure kernel synchronously via `executeKernelSync()` (`js/workers/simKernels.js`), increments `lateFallbacks`, and silently discards the stale worker reply when it eventually arrives.
   - `flushMultiCoreWorkers(state, pool)` drains all in-flight jobs deterministically before multiplayer resync snapshots.

2. **Zero-Copy Transferables & FNV-1a Dirty-Signature Caching (`js/workers/protocol.js`):**
   - Typed arrays are transferred via `ArrayBuffer` transfer lists; for `horizon > 0`, `allowDetach` is disabled so main-thread fallback buffers remain intact if a worker is late.
   - Per-slot FNV-1a 32-bit signatures avoid re-sending unchanged static map grids and navigation graphs (`0` bytes transferred on cache hit). Worker `CACHE_MISS` replies invalidate the slot's cached signature and trigger deterministic synchronous fallback.
   - `packEnvInput()` packs road lane counts as `Uint8Array` (cutting 96×96 env payload from ~63 KB to ~36 KB).

3. **Crash Containment & Fallback:**
   - Both `SimWorkerPool` and `MultiCoreSimWorkerPool` catch `worker.onerror`, reject or mark affected jobs for fallback, respawn crashed slots up to 2 times, and degrade cleanly to single-thread fallback if respawns are exhausted or `Worker` construction fails.
   - Non-enumerable `state._simWorkerPool`, `state._workerCommits`, and `state.workerMetrics` ensure `JSON.stringify(state)` and `tools/world-hash.js` remain unaffected.

---

## 3. Historical Context & Future Roadmap

### Pruned Prototype (Wave 5 Track 5A)
An earlier off-main-thread single-worker simulation prototype (`simThreadWorker.js`, `simThreadClient.js`, `simSnapshot.js`, `workerSimBridge.js`, and `nationWorkerOffload.js`) was pruned in Wave 5 Track 5A (`docs/WORKERS_AND_RESOURCES_GAP_ANALYSIS.md`) because it was never wired into `main.js` and duplicated the live `simPool` + `simWorkerPool` architecture.

### Measured Main-Thread Baseline (`stress_nation`)
Headless profiling on `stress_nation` (`192×192`, `1,200` vehicles) established that normal `game.step()` ticks average `~2.44 ms` (`p95: 7.65 ms`, `p99: 13.33 ms`) with day-boundary spikes around `~19.5 ms`, while Canvas 2D / WebGPU rendering shares the `16.6 ms` frame budget.

### Optional Future Roadmap (If Full Off-Main-Thread Simulation Is Pursued)
If future mega-map targets (`512×512`, `3,000+` vehicles) saturate the main thread even with `simWorkerPool` (`K = 4..10`) and GPU chunk baking:
- **Stage A — Authoritative Sim Thread:** Move the `Game` instance into a dedicated simulation Web Worker that runs the fixed-step loop, executes allowlisted `commandBus` commands (`js/simulation/commandBus.js`), and handles `serialize`/`deserialize` off-thread.
- **Stage B — Double-Buffered Render Snapshots:** Transfer recycled `Float32Array`/`Int32Array` vehicle & dirty-tile buffers (`postMessage` transfer lists) back and forth between the simulation worker and the renderer with zero per-frame GC allocation.
- **Stage C — Direct Worker-to-Worker Offload:** Connect the simulation worker directly to compute workers via `MessageChannel` so heavy A\* / environment / deposit batches bypass main-thread message relay latency.
