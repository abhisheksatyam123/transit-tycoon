# Multi-Threading Architecture Specification

## 1. Current Threading Model

Singularity executes authoritative per-tick kinematics (`game.step()` via `js/ui/core/loop.js`) on the main thread to preserve byte-identical OpenLoco/Classic determinism (`tools/world-hash.js`), while offloading heavy compute and save compression to **three lazily-spawned Web Worker subsystems**. The Civ-RTS unit simulation (`tickCivRts`) also runs on the main thread, except in a Battle Lab battle (unless opened with `?simworker=0`) (below).

```
MAIN THREAD (UI + Input + Camera + Renderer + Authoritative Kinematics)
  • Fixed-step simulation loop (js/ui/core/loop.js)
  • Deterministic vehicle motion, signal reservations, cargo/station queues
  • Routes background work between simPool (K = 0) and simWorkerPool (K > 0), no duplicate packing
   │
   ├─ K = 0 (default)        simPool (lazy)        js/workers/simPool.js + simWorker.js
   │                         2 workers default (1–8); env bands, town env, A* prefetch; IPC gate (workThreshold)
   ├─ K > 0 (opt-in horizon) simWorkerPool (lazy)  js/workers/simWorkerPool.js
   │                         econWorker (1), spatialWorker (1), pathWorker (1–2); fixed-horizon T+K, sync fallback
   └─ Save I/O               saveWorker (lazy, 1)  js/ui/saveWorker.js (streamed JSON + LZ, via storage.js)
```

### Boot Cost & Lazy Spawning

All worker pools use **lazy spawning** so initial page boot starts with **zero** idle background Web Workers in the default Classic / City / Nation configuration (`asyncWorkerHorizon === 0`):

1. **`app.simPool` (`js/workers/simPool.js`, `lazy: true`, `workerCount: 2`):**
   - Constructed in `js/main.js` with `mode: 'idle'` and `workersActive === 0`.
   - Orchestrated by `js/workers/workerOffload.js` when `asyncWorkerHorizon === 0`.
   - Each batch method (`computeEnvironmentPacked`, `computeRoutesParallel`, `evaluateTownsParallel`) first checks `shouldOffloadBatch()` (`js/workers/workThreshold.js`). Small batches below IPC break-even (`< 4096` tiles for env bands, `< 6` requests for route batches, `< 8` towns for town reports) run synchronously without spawning any workers.
   - Workers (`js/workers/simWorker.js`) are spawned lazily on the first batch that passes the offload threshold (or explicit `dispatch()`), and gracefully degrade to `'fallback'` if Web Workers are unavailable or fail to load.

2. **`app.simWorkerPool` (`js/workers/simWorkerPool.js`, `lazy: true`, 3 roles):**
   - Constructed in `js/main.js` with `horizon: initHorizon` (`game.state.settings.asyncWorkerHorizon ?? 0`) and `lazy: true`.
   - When `horizon === 0` (Classic / City / Nation default), zero workers are spawned (`mode: 'idle'`, `workersActive === 0`) and `tickMultiCoreWorkers()` (`js/simulation/core/tick.js`) returns `null` immediately with zero allocations or state mutations.
   - When `setConfig({ horizon: K })` sets `K > 0` (via the Parallel City Workers window `js/ui/windows/system/simWorkers.js`, settings, or loading a save in `app.setGame`), the pool lazily spawns its role workers:
     - `ROLE_ECON` (`econWorker.js`): `1` worker — 24-tick staggered economy phases (`tick % 24 === 0, 6, 12, 18`: `power_water`, `supply_waste`, `distribution_plan`, `workforce_population`).
     - `ROLE_SPATIAL` (`spatialWorker.js`): `1` worker — 20-tick cadence (`tick % 20 === 0` `env_grid`, `tick % 20 === 10` `diagnostics`).
     - `ROLE_PATH` (`pathWorker.js`): `1` worker (`2` when `navigator.hardwareConcurrency >= 6`) — 10-tick batch cadence (`tick % 10 === 5` `path_batch`).
   - When `setConfig({ horizon: 0 })` disables async horizon mode (or `app.setGame` switches to a `horizon === 0` game), the pool resets pending jobs/caches and terminates the idle role workers back to `mode: 'idle'` (`workersActive === 0`).
   - When `horizon > 0`, `workerOffload.step()` skips duplicate `simPool` env/route packing and reads `state._workerCommits.spatial.env_grid` directly.

3. **Save Compression Worker (`js/ui/saveWorker.js`):**
   - Lazily created inside `js/ui/core/save/storage.js` on the first save operation.
   - Streams serialized chunks (`begin` -> `chunk` -> `end`) and runs LZ compression (`js/ui/core/save/lz.js`) off the main thread.

---

### Battle Lab sim worker (`js/simworker/`, on by default)

`?battle=<id>` runs the whole `Game.step` in one module worker (`worker.js`, `host.js`). The page's `game` becomes a mirror: `snapshot.js` copies civ state into it (typed, transferred buffers; no SharedArrayBuffer), and `client.js` replaces the state-changing `Game` methods with messages (`protocol.js` lists them; others are refused with a toast). `&simworker=0` keeps the battle on the main thread.

- Ignored without `?battle=`, and with `?room=`. Joining multiplayer, a new game or a loaded save disposes the worker.
- If the worker cannot start, the battle runs on the main thread. If it dies later, the battle stops and the banner says so; Restart reloads.
- Saves (slot and file export) are serialized in the worker at one tick (`serializeAsync`, `savesElsewhere`). The mirror itself is incomplete: map tiles and `civTrees` changes are not sent (Battle Lab arenas are flat grass), and non-civ state (`EXTRA_KEYS`) can lag by up to 0.5 s. A synchronous `serialize()` (only the fallbacks: packing worker or sim worker failed) still reads the mirror.
- It takes no part in campaign, autosave or lockstep multiplayer.

## 2. Determinism, Caching & Resilience Rules

1. **Fixed-Horizon Deterministic Commit (`T -> T + K`):**
   - Every job scheduled on `MultiCoreSimWorkerPool` at `dispatchTick = T` commits strictly at `commitTick = T + K` in ascending `jobId` order inside `drainReadyCommits(state.tick)`.
   - If a worker reply has not arrived by `commitTick`, the pool executes the identical pure kernel synchronously via `executeKernelSync()` (`js/workers/simKernels.js`), increments `lateFallbacks`, and silently discards the stale worker reply when it eventually arrives.
   - `flushMultiCoreWorkers(state, pool)` drains all in-flight jobs deterministically before multiplayer resync snapshots.

2. **Zero-Copy Transferables & FNV-1a Dirty-Signature Caching (`js/workers/poolProtocol.js`):**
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
If future mega-map targets (`512×512`, `3,000+` vehicles) saturate the main thread even with `simWorkerPool` (`K = 4..10`):
- **Stage A — Authoritative Sim Thread:** Move the `Game` instance into a dedicated simulation Web Worker that runs the fixed-step loop, executes allowlisted `commandBus` commands (`js/simulation/core/commandBus.js`), and handles `serialize`/`deserialize` off-thread.
- **Stage B — Double-Buffered Render Snapshots:** Transfer recycled `Float32Array`/`Int32Array` vehicle & dirty-tile buffers (`postMessage` transfer lists) back and forth between the simulation worker and the renderer with zero per-frame GC allocation.
- **Stage C — Direct Worker-to-Worker Offload:** Connect the simulation worker directly to compute workers via `MessageChannel` so heavy A\* / environment / deposit batches bypass main-thread message relay latency.
