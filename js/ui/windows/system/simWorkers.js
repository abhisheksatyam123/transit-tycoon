/**
 * Parallel City Workers & Wave 19B Multi-Core Worker Telemetry monitor window:
 *  - Wave 19B 3-Role Multi-Core Worker Pool (`app.simWorkerPool`):
 *    - Pool mode badge (`Web Workers (N cores)` vs `Sync Fallback`),
 *    - Active fixed-horizon selector (`K = 0 / 4 / 10 / 20` ticks) updating
 *      `state.settings.asyncWorkerHorizon` and `pool.setConfig({ horizon })`,
 *    - Live main-thread vs off-thread telemetry (`lastSimMs`, `fps`, `ticksPerFrame`),
 *    - Per-role table (`Econ`, `Spatial`, `Path`) with Workers, Dispatched, Completed,
 *      Cache Hits, Late Fallbacks, Avg ms, Max ms, KB Transferred,
 *    - Cadence schedule summary (`Main: 60 FPS kinematics`, `Econ: 24-tick staggered`,
 *      `Spatial/Diag: 20-tick`, `Path: 10-tick batch`).
 *  - Legacy background worker pool (`app.simPool`) compatibility preserved.
 */
import { el, setText, bar, setBar } from '../../core/dom.js';
import { num } from '../../core/format.js';
import { kvGrid, heading, listOrEmpty } from '../common.js';
import { getRouteCacheStats } from '../../../simulation/transport/routing/routeCache.js';

export const WORKER_THREAD_COUNTS = [1, 2, 4, 6, 8];
export const WORKER_HORIZON_OPTIONS = [0, 4, 10, 20];

const ROLE_META = [
  { key: 'econ', label: 'Econ', accent: '#f59e0b' },
  { key: 'spatial', label: 'Spatial', accent: '#38bdf8' },
  { key: 'path', label: 'Path', accent: '#34d399' },
];

const CADENCE_ITEMS = [
  { badge: 'MAIN', text: 'Main: 60 FPS kinematics', color: '#e2e8f0' },
  { badge: 'ECON', text: 'Econ: 24-tick staggered', color: '#fbbf24' },
  { badge: 'SPATIAL', text: 'Spatial/Diag: 20-tick', color: '#38bdf8' },
  { badge: 'PATH', text: 'Path: 10-tick batch', color: '#4ade80' },
];

function isParallelMode(stats) {
  if (typeof stats.usingWorkers === 'boolean') return stats.usingWorkers;
  if (typeof stats.parallel === 'boolean') return stats.parallel;
  if (typeof stats.isParallel === 'boolean') return stats.isParallel;
  if (typeof stats.webWorkers === 'boolean') return stats.webWorkers;
  const mode = String(stats.mode || '').toLowerCase();
  return mode.includes('worker') || mode.includes('parallel');
}

function formatMs(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00 ms';
  return `${n.toFixed(2)} ms`;
}

function formatKb(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0.0 KB';
  return `${(n / 1024).toFixed(1)} KB`;
}

/**
 * Normalize raw legacy pool stats into a consistent view model.
 * @param {any} stats
 */
function normalizePoolStats(stats) {
  const parallel = isParallelMode(stats);
  const rawWorkers = Array.isArray(stats.workers) ? stats.workers : null;
  const rawThreads = Number(
    stats.activeThreads ?? stats.threadCount ?? stats.workerCount ?? stats.size ?? (rawWorkers ? rawWorkers.length : 1),
  );
  const activeThreads = Math.max(1, Math.min(8, Math.round(Number.isFinite(rawThreads) ? rawThreads : 1)));

  const hasZeroId = rawWorkers ? rawWorkers.some((w) => w && w.id === 0) : false;
  const workers = rawWorkers && rawWorkers.length
    ? rawWorkers.map((w, idx) => {
      const displayNum = typeof w?.id === 'number'
        ? (hasZeroId ? w.id + 1 : w.id)
        : idx + 1;
      const busy = Boolean(
        w?.busy ?? (String(w?.status || '').toLowerCase() === 'busy'),
      );
      const completed = Number(w?.completed ?? w?.tasksCompleted ?? w?.completedTasks ?? w?.tasks ?? 0) || 0;
      const avgMs = Number(w?.avgMs ?? w?.avgLatencyMs ?? w?.meanMs ?? 0) || 0;
      return {
        key: String(w?.id ?? displayNum),
        label: typeof w?.id === 'string' && w.id.toLowerCase().startsWith('worker') ? w.id : `Worker #${displayNum}`,
        busy,
        completed,
        avgMs,
        utilisation: typeof w?.utilisation === 'number' ? w.utilisation : null,
        lastError: w?.lastError ? String(w.lastError) : null,
      };
    })
    : Array.from({ length: activeThreads }, (_, idx) => ({
      key: String(idx + 1),
      label: `Worker #${idx + 1}`,
      busy: false,
      completed: 0,
      avgMs: 0,
    }));

  const workerSum = workers.reduce((acc, w) => acc + w.completed, 0);
  const totalTasks = Number(
    stats.totalTasks ?? stats.tasksCompleted ?? stats.completedTasks ?? stats.totalCompleted ?? workerSum,
  ) || 0;
  const avgBatchMs = Number(
    stats.avgBatchMs ?? stats.avgLatencyMs ?? stats.avgBatchLatencyMs ?? stats.avgMs ?? 0,
  ) || 0;

  const b = stats.breakdown || null;
  return {
    parallel, activeThreads, totalTasks, avgBatchMs, workers,
    tasksPerSec: Number(stats.tasksPerSec) || 0,
    batchesByKind: stats.batchesByKind || null,
    cores: typeof stats.hardwareConcurrency === 'number' ? stats.hardwareConcurrency : null,
    batches: Number(stats.batches) || 0,
    skipped: Number(stats.skippedBatches) || 0,
    startupMs: typeof stats.startupBatchMs === 'number' ? stats.startupBatchMs : null,
    breakdown: b,
  };
}

/**
 * Open the draggable Parallel City Workers / Multi-Core Telemetry window.
 * @param {import('../../core/app.js').App} app
 */
export function openSimWorkersWindow(app) {
  let closed = false;
  return app.wm.open('simWorkers', {
    title: 'Parallel City Workers',
    width: 620,
    onClose() { closed = true; },
    build(body) {
      const na = el('div.empty', { text: 'Pool not initialized' });
      const content = el('div');

      // =========================================================================
      // Section 1: Wave 19B 3-Role Multi-Core Worker Pool (Railhead Dispatch v2)
      // =========================================================================
      const mcWrap = el('div', {
        style: {
          marginBottom: '12px',
          padding: '10px',
          borderRadius: '6px',
          background: 'var(--panel-elev, #211f1b)',
          border: '1px solid var(--border-strong, #464037)',
        },
      });

      const mcHeaderRow = el('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '8px',
        },
      });
      const mcModeBadge = el('span.small.mono', {
        style: {
          display: 'inline-block',
          padding: '3px 9px',
          borderRadius: '999px',
          fontWeight: '600',
          border: '1px solid var(--border-strong, #464037)',
        },
      });
      const mcErrorBadge = el('span.small.mono', {
        style: {
          display: 'none',
          padding: '2px 7px',
          borderRadius: '999px',
          fontWeight: '600',
          color: '#f87171',
          background: 'rgba(248,113,113,0.14)',
          border: '1px solid rgba(248,113,113,0.45)',
        },
      });
      const mcHorizonBadge = el('span.small.mono.muted');
      mcHeaderRow.append(mcModeBadge, mcErrorBadge, mcHorizonBadge);

      // Fixed-horizon K selector (0 / 4 / 10 / 20 ticks)
      const horizonRow = el('div.btn-row', {
        style: { marginTop: '4px', marginBottom: '8px', alignItems: 'center' },
      });
      horizonRow.append(el('span.small.muted', { text: 'Commit Horizon:' }));
      const horizonBtns = new Map();
      for (const k of WORKER_HORIZON_OPTIONS) {
        const label = k === 0 ? 'K = 0 (Classic)' : `K = ${k}`;
        const btn = el('button.btn.sm', {
          type: 'button',
          text: label,
          title: k === 0
            ? 'Classic synchronous mode (horizon 0, zero async worker dispatches)'
            : `Set deterministic fixed commit horizon to ${k} ticks`,
          onclick: () => {
            const st = app.game && app.game.state;
            if (st) {
              if (!st.settings || typeof st.settings !== 'object') st.settings = {};
              st.settings.asyncWorkerHorizon = k;
            }
            const pool = app.simWorkerPool;
            if (pool && typeof pool.setConfig === 'function') {
              pool.setConfig({ horizon: k });
            }
            if (k === 0 && pool && typeof pool.reset === 'function') {
              pool.reset();
            }
            app.toast?.(
              k === 0
                ? 'Worker horizon set to K = 0 (Classic Sync Mode)'
                : `Worker commit horizon set to K = ${k} ticks`,
              'info',
            );
            refresh();
          },
        });
        horizonBtns.set(k, btn);
        horizonRow.append(btn);
      }

      // Main-thread vs off-thread timing KPIs
      mcWrap.append(mcHeaderRow, horizonRow);
      const mcKpi = kvGrid(mcWrap, ['Main Tick', 'Frame Rate', 'Ticks / Frame', 'Off-Thread Avg']);

      // Per-role table (Econ, Spatial, Path) wrapped in horizontal scroll container
      const roleCols = '0.95fr 0.65fr 0.85fr 0.85fr 0.8fr 0.7fr 0.75fr 0.75fr 0.9fr';
      const roleHead = el(
        'div.table-head',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: roleCols,
            gap: '6px',
            alignItems: 'center',
            marginTop: '6px',
            padding: '5px 8px',
            fontSize: '11px',
            fontWeight: '600',
            whiteSpace: 'nowrap',
            background: 'var(--surface-well, #161513)',
            borderBottom: '1px solid var(--border-strong, #464037)',
            borderRadius: '4px 4px 0 0',
          },
        },
        el('span', { text: 'Role' }),
        el('span.num', { text: 'Workers' }),
        el('span.num', { text: 'Dispatched' }),
        el('span.num', { text: 'Completed' }),
        el('span.num', { text: 'Cache Hits' }),
        el('span.num', { text: 'Late FB' }),
        el('span.num', { text: 'Avg ms' }),
        el('span.num', { text: 'Max ms' }),
        el('span.num', { text: 'KB Xfer' }),
      );
      const roleTableBody = el('div.list');
      const roleTableWrap = el(
        'div',
        {
          style: {
            overflowX: 'auto',
            width: '100%',
            border: '1px solid var(--border-strong, #464037)',
            borderRadius: '4px',
            background: 'var(--surface-well, #161513)',
          },
        },
        el('div', { style: { minWidth: '540px' } }, roleHead, roleTableBody),
      );
      const roleRowMap = new Map();
      for (const meta of ROLE_META) {
        const row = el(
          'div.list-row',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: roleCols,
              gap: '4px',
              alignItems: 'center',
              fontSize: '11px',
            },
          },
          el('span.name', { text: meta.label, style: { color: meta.accent, fontWeight: '600' } }),
          el('span.mono.num', { text: '0' }),
          el('span.mono.num', { text: '0' }),
          el('span.mono.num', { text: '0' }),
          el('span.mono.num', { text: '0' }),
          el('span.mono.num', { text: '0' }),
          el('span.mono.num', { text: '0.00' }),
          el('span.mono.num', { text: '0.00' }),
          el('span.mono.num', { text: '0.0 KB' }),
        );
        roleRowMap.set(meta.key, row);
        roleTableBody.append(row);
      }

      // Cadence schedule summary
      const cadenceGrid = el('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '4px 8px',
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          background: 'var(--surface-well, #161513)',
          border: '1px solid var(--border-strong, #464037)',
        },
      });
      for (const item of CADENCE_ITEMS) {
        cadenceGrid.append(
          el('div.small.mono', {
            text: item.text,
            style: { color: item.color, fontSize: '11px' },
          }),
        );
      }

      mcWrap.append(
        heading('Multi-Core Roles (Econ / Spatial / Path)'),
        roleTableWrap,
        heading('Cadence Schedule'),
        cadenceGrid,
      );

      // =========================================================================
      // Section 2: Legacy Parallel City Workers Pool (`app.simPool`)
      // =========================================================================
      const legacyWrap = el('div');

      const badgeRow = el('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '8px',
        },
      });
      const modeBadge = el('span.small.mono', {
        style: {
          display: 'inline-block',
          padding: '3px 8px',
          borderRadius: '999px',
          fontWeight: '600',
          border: '1px solid var(--border-strong, #464037)',
        },
      });
      const threadHint = el('span.small.muted.mono');
      badgeRow.append(modeBadge, threadHint);
      legacyWrap.append(badgeRow);
      legacyWrap.append(el('div.small.muted', {
        style: { marginBottom: '8px' },
        text: 'Workers compute environment (noise/pollution) maps, parallel town environment reports, and deterministic A* next-order route prefetching for active road/rail fleets. Per-tick vehicle motion & blocking stays deterministic on the main thread.',
      }));

      const kpi = kvGrid(legacyWrap, ['Active Threads', 'Total Parallel Tasks', 'Avg Batch Latency']);
      const kpi2 = kvGrid(legacyWrap, ['Main thread / batch', 'Worker compute', 'Waiting for main thread', 'Batches run / skipped']);
      const kpi3 = kvGrid(legacyWrap, ['Tasks / sec', 'Task Mix', 'Sim Loop']);

      const threadRow = el('div.btn-row', { style: { marginTop: '4px', marginBottom: '8px' } });
      const threadBtns = new Map();
      for (const n of WORKER_THREAD_COUNTS) {
        const btn = el('button.btn.sm', {
          type: 'button',
          text: `${n}`,
          title: `Resize worker pool to ${n} thread${n === 1 ? '' : 's'}`,
          onclick: () => {
            const pool = app.simPool;
            if (!pool || typeof pool.resize !== 'function') {
              app.toast?.('Worker pool resize unavailable', 'warn');
              return;
            }
            try {
              const res = pool.resize(n);
              app.toast?.(`Worker pool resized to ${n} thread${n === 1 ? '' : 's'}`, 'info');
              refresh();
              if (res && typeof res.then === 'function') {
                res.then(() => refresh()).catch(() => {});
              }
            } catch (err) {
              app.toast?.(err?.message || 'Failed to resize worker pool', 'warn');
            }
          },
        });
        threadBtns.set(n, btn);
        threadRow.append(btn);
      }

      const workerHead = el(
        'div.table-head',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: '1.1fr 0.7fr 0.8fr 0.9fr 1.2fr',
            gap: '6px',
            alignItems: 'center',
          },
        },
        el('span', { text: 'Worker' }),
        el('span', { text: 'Status' }),
        el('span.num', { text: 'Tasks' }),
        el('span.num', { text: 'Avg ms' }),
        el('span', { text: 'Load' }),
      );
      const workerList = el('div.list');

      const benchControls = el('div.btn-row', { style: { marginTop: '4px', marginBottom: '6px' } });
      const benchStatus = el('span.small.muted');
      let benchRunning = false;
      let lastBench = null;

      const benchGridWrap = el('div', {
        style: {
          padding: '8px 10px',
          borderRadius: '6px',
          background: 'var(--surface-well, #161513)',
          border: '1px solid var(--border-strong, #464037)',
        },
      });
      const benchEmpty = el('div.small.muted', { text: 'Click "Run Parallel Benchmark" to measure environment-map throughput.' });
      const benchKpiWrap = el('div', { style: { display: 'none' } });
      const benchKpi = kvGrid(benchKpiWrap, ['Env Pass', 'Route Pass', 'Total Time', 'Tiles Processed', 'Routes Solved']);
      benchGridWrap.append(benchEmpty, benchKpiWrap);

      const applyBenchmarkResult = (result) => {
        if (!result || typeof result !== 'object') return;
        lastBench = {
          envMs: Number(result.envMs ?? 0) || 0,
          routeMs: Number(result.routeMs ?? 0) || 0,
          vehicleMs: Number(result.vehicleMs ?? 0) || 0,
          totalMs: Number(result.totalMs ?? (Number(result.envMs) || 0)) || 0,
          tilesProcessed: Number(result.tilesProcessed ?? 0) || 0,
          routesSolved: Number(result.routesSolved ?? 0) || 0,
          vehiclesAnalyzed: Number(result.vehiclesAnalyzed ?? 0) || 0,
        };
        benchEmpty.style.display = 'none';
        benchKpiWrap.style.display = '';
        benchKpi['Env Pass'](formatMs(lastBench.envMs));
        benchKpi['Route Pass'](formatMs(lastBench.routeMs));
        benchKpi['Total Time'](formatMs(lastBench.totalMs));
        benchKpi['Tiles Processed'](num(lastBench.tilesProcessed));
        benchKpi['Routes Solved'](num(lastBench.routesSolved));
        setText(benchStatus, `Last run: ${formatMs(lastBench.totalMs)}`);
      };

      const benchBtn = el('button.btn.sm', {
        type: 'button',
        text: 'Run Parallel Benchmark',
        onclick: () => {
          if (benchRunning) return;
          const pool = app.simPool;
          const runBench = pool && (typeof pool.runFullBenchmark === 'function' ? pool.runFullBenchmark.bind(pool) : (typeof pool.runBenchmark === 'function' ? pool.runBenchmark.bind(pool) : null));
          if (!runBench) {
            app.toast?.('Benchmark unavailable', 'warn');
            return;
          }
          try {
            const out = runBench(app.game?.state);
            if (out && typeof out.then === 'function') {
              benchRunning = true;
              benchBtn.disabled = true;
              setText(benchBtn, 'Running Benchmark...');
              setText(benchStatus, 'Running...');
              out
                .then((res) => {
                  if (closed || body.isConnected === false) return;
                  applyBenchmarkResult(res);
                  app.toast?.(`Benchmark complete (${formatMs(res?.totalMs ?? 0)})`, 'good');
                })
                .catch((err) => {
                  if (closed || body.isConnected === false) return;
                  setText(benchStatus, 'Benchmark failed');
                  app.toast?.(err?.message || 'Parallel benchmark failed', 'warn');
                })
                .finally(() => {
                  benchRunning = false;
                  if (closed || body.isConnected === false) return;
                  benchBtn.disabled = false;
                  setText(benchBtn, 'Run Parallel Benchmark');
                  refresh();
                });
            } else {
              applyBenchmarkResult(out);
              app.toast?.(`Benchmark complete (${formatMs(out?.totalMs ?? 0)})`, 'good');
              refresh();
            }
          } catch (err) {
            setText(benchStatus, 'Benchmark failed');
            app.toast?.(err?.message || 'Parallel benchmark failed', 'warn');
          }
        },
      });
      benchControls.append(benchBtn, benchStatus);

      legacyWrap.append(
        heading('Thread Pool Size'),
        threadRow,
        heading('Workers'),
        workerHead,
        workerList,
        heading('Parallel Benchmark'),
        benchControls,
        benchGridWrap,
      );

      content.append(mcWrap, legacyWrap);
      body.append(na, content);

      const refresh = () => {
        const mcTel = app.simWorkerPool?.getTelemetry?.() ?? null;
        const legacyStats = app.simPool?.getStats?.() ?? null;
        const hasAny = Boolean(mcTel || legacyStats);

        na.style.display = hasAny ? 'none' : '';
        content.style.display = hasAny ? '' : 'none';
        if (!hasAny) {
          setText(na, 'Pool not initialized');
          return;
        }

        // Update Wave 19B 3-Role Multi-Core Worker Pool section
        mcWrap.style.display = mcTel ? '' : 'none';
        if (mcTel) {
          const activeHorizon = app.game?.state?.settings?.asyncWorkerHorizon ?? mcTel.horizon ?? 0;
          const isWorkers = mcTel.mode === 'workers';
          if (Number(activeHorizon) === 0) {
            setText(mcModeBadge, 'Classic Sync (K = 0)');
            mcModeBadge.style.color = '#94a3b8';
            mcModeBadge.style.background = 'rgba(148,163,184,0.14)';
            mcModeBadge.style.borderColor = 'rgba(148,163,184,0.45)';
          } else if (isWorkers) {
            setText(mcModeBadge, `Web Workers (${mcTel.hardwareConcurrency || mcTel.totalWorkers || 1} cores)`);
            mcModeBadge.style.color = '#4ade80';
            mcModeBadge.style.background = 'rgba(34,197,94,0.14)';
            mcModeBadge.style.borderColor = 'rgba(34,197,94,0.45)';
          } else {
            setText(mcModeBadge, 'Sync Fallback');
            mcModeBadge.style.color = '#fbbf24';
            mcModeBadge.style.background = 'rgba(245,158,11,0.14)';
            mcModeBadge.style.borderColor = 'rgba(245,158,11,0.45)';
          }

          const hasWorkerErr = Boolean((mcTel.crashedWorkers || 0) > 0 || mcTel.lastError);
          mcErrorBadge.style.display = hasWorkerErr ? 'inline-block' : 'none';
          if (hasWorkerErr) {
            const crashedPart = (mcTel.crashedWorkers || 0) > 0 ? `${mcTel.crashedWorkers} crashed` : 'error';
            const errMsg = mcTel.lastError ? `: ${mcTel.lastError}` : '';
            setText(mcErrorBadge, `Worker ${crashedPart}${errMsg}`);
            mcErrorBadge.title = mcTel.lastError || 'Worker error detected';
          }
          setText(
            mcHorizonBadge,
            `Horizon K = ${activeHorizon} · Pending ${num(mcTel.pending || 0)} · Stale ${num(mcTel.staleRepliesDiscarded || 0)}`,
          );

          for (const [k, btn] of horizonBtns) {
            btn.classList.toggle('active', Number(activeHorizon) === k);
          }

          const ls = app.loopStats || null;
          mcKpi['Main Tick'](ls ? `${formatMs(ls.simMsAvg ?? ls.lastSimMs ?? 0)}${ls.simMsAvg != null && ls.lastSimMs != null ? ` (last ${formatMs(ls.lastSimMs)})` : ''}` : '—');
          mcKpi['Frame Rate'](ls ? `${num(ls.fps || 0)} fps` : '—');
          mcKpi['Ticks / Frame'](ls ? `${num(ls.ticksPerFrame || 0)}` : '—');
          mcKpi['Off-Thread Avg'](`${formatMs(mcTel.avgMs || 0)} (${num(mcTel.completed || 0)} jobs)`);

          const roles = mcTel.roles || {};
          for (const meta of ROLE_META) {
            const row = roleRowMap.get(meta.key);
            const r = roles[meta.key] || {};
            if (!row) continue;
            setText(row.children[1], num(r.workers || 0));
            setText(row.children[2], num(r.dispatched || 0));
            setText(row.children[3], num(r.completed || 0));
            setText(row.children[4], num(r.cacheHits || 0));
            setText(row.children[5], num(r.lateFallbacks || 0));
            setText(row.children[6], (Number(r.avgMs) || 0).toFixed(2));
            setText(row.children[7], (Number(r.maxMs) || 0).toFixed(2));
            setText(row.children[8], formatKb(r.bytesTransferred || 0));
          }
        }

        // Update legacy simPool section
        legacyWrap.style.display = legacyStats ? '' : 'none';
        if (!legacyStats) return;

        const view = normalizePoolStats(legacyStats);

        if (view.parallel) {
          setText(modeBadge, 'Web Workers (Parallel)');
          modeBadge.style.color = '#4ade80';
          modeBadge.style.background = 'rgba(34,197,94,0.14)';
          modeBadge.style.borderColor = 'rgba(34,197,94,0.45)';
        } else {
          setText(modeBadge, 'Single-Thread Fallback');
          modeBadge.style.color = '#fbbf24';
          modeBadge.style.background = 'rgba(245,158,11,0.14)';
          modeBadge.style.borderColor = 'rgba(245,158,11,0.45)';
        }

        const busyCount = view.workers.filter((w) => w.busy).length;
        setText(threadHint, `${busyCount}/${view.activeThreads} busy`);

        kpi['Active Threads'](`${view.activeThreads} / 8 max${view.cores ? ` · ${view.cores} CPU cores` : ''}`);
        kpi['Total Parallel Tasks'](num(view.totalTasks));
        kpi['Avg Batch Latency'](formatMs(view.avgBatchMs) + (view.breakdown ? ' (last 20)' : ''));
        const bd = view.breakdown;
        kpi2['Main thread / batch'](bd ? `${formatMs(bd.mainThreadMs)} (pack ${formatMs(bd.prepMs)}, send ${formatMs(bd.sendMs)}, merge ${formatMs(bd.mergeMs)})` : '—');
        kpi2['Worker compute'](bd ? `${formatMs(bd.computeMs)} (start delay ${formatMs(bd.inMs)})` : '—');
        kpi2['Waiting for main thread'](bd ? formatMs(bd.replyWaitMs) : '—');
        kpi2['Batches run / skipped'](`${num(view.batches)} / ${num(view.skipped)} (skipped = map unchanged)${view.startupMs !== null ? ` · start-up ${formatMs(view.startupMs)}` : ''}`);

        kpi3['Tasks / sec'](`${view.tasksPerSec.toFixed(1)} tasks/s`);
        const bk = view.batchesByKind;
        const rc = app.game?.state ? getRouteCacheStats(app.game.state) : null;
        const rcText = rc && (rc.hits > 0 || rc.size > 0) ? ` · Cache ${num(rc.hits)} hits (${Math.round(rc.hitRate * 100)}%)` : '';
        kpi3['Task Mix'](bk ? `Env ${num(bk.env)} · Towns ${num(bk.townEnv || 0)} · Routes ${num(bk.routes ?? legacyStats.routeBatches ?? 0)}${rcText}` : '—');
        const ls = app.loopStats || null;
        if (ls && ls.targetTps > 0) {
          kpi3['Sim Loop'](`${ls.tps}/${ls.targetTps} tps (${ls.behind ? 'behind' : 'on-time'}, ${ls.simMsAvg} ms/frame)`);
        } else if (ls) {
          kpi3['Sim Loop'](`Paused (${ls.fps} fps)`);
        } else {
          kpi3['Sim Loop']('—');
        }

        for (const [n, btn] of threadBtns) {
          btn.classList.toggle('active', n === view.activeThreads);
        }

        const maxTasks = Math.max(1, ...view.workers.map((w) => w.completed));
        listOrEmpty(
          workerList,
          view.workers,
          (w) => w.key,
          () => el(
            'div.list-row',
            {
              style: {
                display: 'grid',
                gridTemplateColumns: '1.1fr 0.7fr 0.8fr 0.9fr 1.2fr',
                gap: '6px',
                alignItems: 'center',
              },
            },
            el('span.name'),
            el('span.small.mono'),
            el('span.mono.num'),
            el('span.mono.num'),
            bar(0, '#38bdf8'),
          ),
          (row, w) => {
            setText(row.children[0], w.label);
            setText(row.children[1], w.lastError ? 'Err' : (w.busy ? 'Busy' : 'Idle'));
            row.children[1].style.color = w.lastError ? '#f87171' : (w.busy ? '#38bdf8' : '#94a3b8');
            setText(row.children[2], num(w.completed));
            setText(row.children[3], formatMs(w.avgMs));
            const frac = w.utilisation !== null ? Math.min(1, w.utilisation * 10) : (w.busy ? Math.max(0.25, w.completed / maxTasks) : (w.completed / maxTasks));
            row.title = w.lastError ? `Last error: ${w.lastError}` : (w.utilisation !== null ? `Computing ${(w.utilisation * 100).toFixed(1)}% of the time (bar scaled x10)` : '');
            setBar(row.children[4], frac, w.busy ? '#38bdf8' : '#22c55e');
          },
          'No workers active',
        );
      };

      refresh();
      return refresh;
    },
  });
}
