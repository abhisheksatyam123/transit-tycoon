# Multi-Threading Architecture Specification

## 1. Problem Statement & Measured Baselines

Browser profiling on `stress_nation` (`192×192`, `1,200` vehicles, Republic/Nation mode) showed:

- **Sim Loop on Main Thread:** `17/40 tps (behind, 22.4 ms/frame)`
- **Parallel City Workers (`simPool` = 4 workers):**
  - `Worker compute: 0.60 ms` (`0.29–0.44 ms` per task, `2.0 tasks/s`)
  - `Waiting for main thread: 451.90 ms`

Headless Bun profiling of `stress_nation` (`200` ticks after warmup, `50` snapshot packs):

| Metric | Measured Value |
|---|---|
| Vehicles | `1,200` |
| Normal tick avg (`game.step()`) | `2.436 ms` (`p50: 1.649 ms`, `p95: 7.649 ms`, `p99: 13.333 ms`) |
| Day-boundary ticks (`2` days) | `38.93 ms` total (`~19.5 ms` per day boundary) |
| Zero-copy snapshot pack (`packRenderSnapshot`) | `0.544 ms` avg |
| Zero-copy transfer payload | `34,680` bytes (`~33.9 KB` total) |

**Root Cause:** `main.js` + `ui/loop.js` execute `game.step()` synchronously on the main UI/render thread. When normal spikes (`7.6–13.3 ms`) or day-boundary ticks (`~19.5 ms`) combine with Canvas 2D rendering inside a `16.6 ms` frame budget, the main thread saturates—stalling both TPS and worker message delivery (`451.9 ms`). Meanwhile, the 4 `simPool` threads only handle periodic environment grids and up to `32` A\* prefetches every `12` ticks (`0.60 ms` work).

---

## 2. Target 4-Lane Threading Model

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Lane 1: MAIN THREAD (UI + Input + Camera + Canvas 2D Compositor)        │
│  • Native 60+ fps rAF loop; never runs `game.step()` or A*              │
│  • Reads transferred TypedArray render snapshots (double-buffered)      │
│  • Interpolates vehicle motion between snapshots using elapsed `dt`     │
│  • Sends player build/order commands via RPC (`cmd`) to Sim Worker      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ TypedArray Transfer (zero-copy)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Lane 2: DEDICATED SIMULATION WORKER (`js/workers/simThreadWorker.js`)   │
│  • Owns the authoritative `Game` instance off the main thread           │
│  • Runs fixed-step `40 TPS × speed` loop (`locoTick`, signals, Nation)  │
│  • Applies allowlisted `Game` commands deterministically (`cmd`)        │
│  • Handles `serialize` / `load` (`Game.deserialize`) off main thread    │
│  • Emits zero-copy `Float32Array` / `Int32Array` snapshots + dirty rect │
└──────────────┬──────────────────────────────────┬───────────────────────┘
               │ Heavy bursts (map/deposits/A*)   │ Async compression
               ▼                                  ▼
┌──────────────────────────────────┐  ┌───────────────────────────────────┐
│ Lane 3: COMPUTE POOL (1–2 Workers)│ │ Lane 4: I/O / CHUNK WORKER        │
│  (`js/workers/simPool.js`)        │ │  • `saveWorker` (gzip/JSON save)  │
│  • Parallel A* route solving      │ │  • Future OffscreenCanvas baking  │
│  • 512×512 deposit/env generation │ │    for ground & static chunk cache│
│  • Workforce catchment matrices   │ └───────────────────────────────────┘
└──────────────────────────────────┘
```

### Design Rules

1. **Simulation State Stays Unified in One Sim Worker:**
   Vehicle motion, signal block reservations (`state.resv`), road lane blocking, and station cargo queues share mutable tile state per tick. Keeping one persistent `Game` instance inside `simThreadWorker.js` avoids cross-worker locking/re-serialization while removing all `game.step()` cost from the main thread.
2. **Right-Sized Compute Pool (`workerCount: 2` by default in `main.js`):**
   Keep `simPool` small (`2` workers by default; user-resizable `1–8`) for burst parallel workloads (`512×512` deposit/environment generation, workforce matrices, parallel A\* route batches) instead of idling 4 background threads.
3. **Zero-Copy Buffer Recycling:**
   `packRenderSnapshot` transfers `ArrayBuffer`s (`vehicles`, `nationBuildings`, `nationConstructionSites`) via `postMessage(res, transfer)`. Once the main thread renders/caches a frame, buffers can be returned in subsequent step requests so per-frame GC allocation drops near zero.
4. **Targeted Dirty-Area Ground Invalidation:**
   Commands (`buildRoad`, `buildRail`, `demolish`, etc.) already compute `{ area: { x0, y0, x1, y1 } }`. Returning `area` on `cmd` responses lets the main thread call `renderer.invalidateGround(area)` directly without scanning `map.tiles`.

---

## 3. Rollout Phases

- **Phase 1 (Complete):** Profiled `stress_nation` tick vs snapshot costs (`2.44 ms` normal / `19.5 ms` day spike vs `0.54 ms` snapshot pack) and reduced default browser `simPool` threads from `4` to `2` in `js/main.js`.
- **Phase 2 (Implemented in Worker Stack):**
  - Expanded `simThreadWorker.js` `dispatchCommand` with an allowlist of public `Game` commands (build, demolish, vehicle, orders, undo, Nation, city buildings).
  - Added `serialize` and `load` (`Game.deserialize`) RPC handlers in `simThreadWorker.js` and `serialize()` / `load()` helpers in `simThreadClient.js`.
- **Phase 3 (Next):** Extend `simSnapshot.js` with render-segment packing (`[vid, partCode, x, y, ang, dir, fill, flags]`) + dirty-tile deltas, and wire `createSimThreadClient` behind a toggle in `main.js` so `renderer.collectVehicles()` renders directly from worker snapshots.
- **Phase 4 (Optional):** Allow `simThreadWorker` to dispatch parallel A\* / env batches directly to `simPool` compute workers (eliminating the `451.9 ms` main-thread relay latency) and bake static chunks via `OffscreenCanvas`.
