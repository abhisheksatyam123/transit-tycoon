/**
 * Parallel City Workers monitor window:
 *  - Shows execution mode badge (Web Workers (Parallel) vs Single-Thread Fallback),
 *    active thread count (1–8), total parallel tasks completed, and average batch latency (ms).
 *  - Provides thread-count selector buttons (1, 2, 4, 6, 8) wired to app.simPool.resize(n).
 *  - Displays live per-worker rows/bars (Worker #1..#N, Idle/Busy status, completed tasks, avg ms).
 *  - Provides a "Run Parallel Benchmark" button calling app.simPool.runBenchmark(app.game.state).
 */
import { el, setText, bar, setBar } from '../dom.js';
import { num } from '../format.js';
import { kvGrid, heading, listOrEmpty } from './common.js';
import { getRouteCacheStats } from '../../simulation/routeCache.js';

export const WORKER_THREAD_COUNTS = [1, 2, 4, 6, 8];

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

/**
 * Normalize raw pool stats into a consistent view model.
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
 * Open the draggable Parallel City Workers monitor window.
 * @param {import('../app.js').App} app
 */
export function openSimWorkersWindow(app) {
  return app.wm.open('simWorkers', {
    title: 'Parallel City Workers',
    width: 520,
    build(body) {
      const na = el('div.empty', { text: 'Pool not initialized' });
      const content = el('div');

      // Mode badge row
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
          border: '1px solid rgba(148,163,184,0.35)',
        },
      });
      const threadHint = el('span.small.muted.mono');
      badgeRow.append(modeBadge, threadHint);
      content.append(badgeRow);
      content.append(el('div.small.muted', { style: { marginBottom: '8px' }, text: 'Workers compute environment (noise/pollution) maps, parallel town environment reports, and deterministic A* next-order route prefetching for active road/rail fleets. Per-tick vehicle motion & blocking stays deterministic on the main thread.' }));

      // Summary KPIs
      const kpi = kvGrid(content, ['Active Threads', 'Total Parallel Tasks', 'Avg Batch Latency']);
      // Where a batch's time goes (rolling means of the last 20 batches). Latency used to be a lifetime
      // mean that mostly measured time spent waiting for the main thread (rendering), not worker work.
      const kpi2 = kvGrid(content, ['Main thread / batch', 'Worker compute', 'Waiting for main thread', 'Batches run / skipped']);
      const kpi3 = kvGrid(content, ['Tasks / sec', 'Task Mix', 'Sim Loop']);

      // Thread-count selector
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

      // Per-worker table/bars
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

      // Benchmark section
      const benchControls = el('div.btn-row', { style: { marginTop: '4px', marginBottom: '6px' } });
      const benchStatus = el('span.small.muted');
      let benchRunning = false;
      let lastBench = null;

      const benchGridWrap = el('div', {
        style: {
          padding: '8px 10px',
          borderRadius: '6px',
          background: 'rgba(15,23,42,0.5)',
          border: '1px solid rgba(148,163,184,0.22)',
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
                  applyBenchmarkResult(res);
                  app.toast?.(`Benchmark complete (${formatMs(res?.totalMs ?? 0)})`, 'good');
                })
                .catch((err) => {
                  setText(benchStatus, 'Benchmark failed');
                  app.toast?.(err?.message || 'Parallel benchmark failed', 'warn');
                })
                .finally(() => {
                  benchRunning = false;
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

      content.append(
        heading('Thread Pool Size'),
        threadRow,
        heading('Workers'),
        workerHead,
        workerList,
        heading('Parallel Benchmark'),
        benchControls,
        benchGridWrap,
      );

      body.append(na, content);

      const refresh = () => {
        const stats = app.simPool?.getStats?.() ?? null;
        na.style.display = stats ? 'none' : '';
        content.style.display = stats ? '' : 'none';
        if (!stats) {
          setText(na, 'Pool not initialized');
          return;
        }

        const view = normalizePoolStats(stats);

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
        kpi3['Task Mix'](bk ? `Env ${num(bk.env)} · Towns ${num(bk.townEnv || 0)} · Routes ${num(bk.routes ?? stats.routeBatches ?? 0)}${rcText}` : '—');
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
            // Load = share of time spent computing (real utilisation); task-count ratio only for old stats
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
