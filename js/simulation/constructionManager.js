/**
 * Construction Manager (pure, deterministic simulation subsystem).
 *
 * Manages queued and active infrastructure build jobs for roads, rail/train lines, water bridges,
 * road/rail flyovers (land bridges), and tunnels. Each active job spawns specialized construction
 * vehicles that traverse the work site and play job-specific animations until the job completes
 * and commits the real underlying infrastructure.
 *
 * State lives lazily in state.construction = { nextId, jobs:[], completed:0, canceled:0 }.
 * When no jobs exist, constructionTick() is an O(1) no-op so baseline saves/hashes are untouched.
 */
import { CONSTRUCTION_VEHICLES, CONSTRUCTION_JOB_PROFILES } from '../config/constructionVehicles.js';
import { buildLine, buildTunnel } from './cmdTrack.js';
import { buildLandBridge } from './landBridges.js';
import { linePath } from './network.js';
import { notify } from './news.js';
import { dirBetween } from './constants.js';

export const MAX_ACTIVE_JOBS = 12;

/** Ensure lazy state.construction container exists. */
function ensureStore(state) {
  if (!state.construction) state.construction = { nextId: 1, jobs: [], completed: 0, canceled: 0 };
  return state.construction;
}

/** Execute or dry-run the underlying simulation build command for a job spec. */
function runBuildCommand(ctx, job, dryRun) {
  const opts = { ...(job.opts || {}), dryRun };
  if (job.kind === 'tunnel') {
    return buildTunnel(ctx, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'rail' });
  }
  if (job.kind === 'flyover') {
    return buildLandBridge(ctx, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'road' });
  }
  const layer = job.layer || (job.kind === 'rail' ? 'rail' : 'road');
  return buildLine(ctx, layer, job.x0, job.y0, job.x1, job.y1, opts);
}

/** Create deterministic worker vehicles assigned to a construction job. */
function createWorkers(jobId, kind, tiles) {
  const prof = CONSTRUCTION_JOB_PROFILES[kind] || CONSTRUCTION_JOB_PROFILES.road;
  const n = Math.max(1, tiles.length);
  return prof.crew.map((vehType, idx) => {
    const spec = CONSTRUCTION_VEHICLES[vehType] || CONSTRUCTION_VEHICLES.excavator;
    const tileIdx = Math.min(n - 1, Math.floor((idx / Math.max(1, prof.crew.length)) * n));
    const cur = tiles[tileIdx];
    const nxt = tiles[Math.min(n - 1, tileIdx + 1)];
    const dir = (cur && nxt && (cur.x !== nxt.x || cur.y !== nxt.y)) ? dirBetween(cur.x, cur.y, nxt.x, nxt.y) : 2;
    return {
      id: jobId * 10 + idx + 1,
      vehicleType: spec.id,
      anim: spec.anim,
      tileIdx,
      progress: 0,
      forward: true,
      x: cur.x,
      y: cur.y,
      dir,
      animFrame: idx * 7,
    };
  });
}

/**
 * Queue a new construction job (validates with dryRun first).
 * @param {{state:any, emit?:Function}} ctx
 * @param {{kind:'road'|'rail'|'bridge'|'flyover'|'tunnel', x0:number, y0:number, x1:number, y1:number, layer?:'road'|'rail', opts?:object}} spec
 * @returns {{ok:true, job:any, cost:number}|{ok:false, error:string}}
 */
export function queueConstructionJob(ctx, spec) {
  const { state } = ctx;
  const kind = spec && spec.kind;
  const prof = CONSTRUCTION_JOB_PROFILES[kind];
  if (!prof) return { ok: false, error: `Unknown construction job kind: ${kind}` };
  const store = ensureStore(state);
  const openCount = store.jobs.filter((j) => j.status === 'active' || j.status === 'paused').length;
  if (openCount >= MAX_ACTIVE_JOBS) return { ok: false, error: `Maximum ${MAX_ACTIVE_JOBS} active construction jobs` };

  const layer = spec.layer || (kind === 'rail' ? 'rail' : 'road');
  const candidate = {
    kind, layer,
    x0: spec.x0, y0: spec.y0, x1: spec.x1, y1: spec.y1,
    opts: spec.opts ? { ...spec.opts } : {},
  };
  const check = runBuildCommand(ctx, candidate, true);
  if (!check.ok) return check;

  const tiles = linePath(spec.x0, spec.y0, spec.x1, spec.y1);
  if (!tiles.length) return { ok: false, error: 'Empty construction path' };

  const id = store.nextId++;
  const totalTicks = Math.max(24, tiles.length * prof.ticksPerTile);
  const job = {
    id, kind, layer,
    label: `${prof.label} (${spec.x0},${spec.y0}→${spec.x1},${spec.y1})`,
    x0: spec.x0, y0: spec.y0, x1: spec.x1, y1: spec.y1,
    opts: candidate.opts,
    tiles,
    cost: check.cost || 0,
    totalTicks,
    elapsedTicks: 0,
    progress: 0,
    status: 'active',
    phase: prof.phases[0],
    workers: createWorkers(id, kind, tiles),
  };
  store.jobs.push(job);
  notify(ctx, `Construction started: ${job.label}`, 'info', 'general');
  if (ctx.emit) ctx.emit('construction', { status: 'started', job });
  return { ok: true, job, cost: job.cost };
}

/** Pause an active job. */
export function pauseConstructionJob(ctx, jobId) {
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'active') return { ok: false, error: 'Active job not found' };
  job.status = 'paused';
  return { ok: true, job };
}

/** Resume a paused job. */
export function resumeConstructionJob(ctx, jobId) {
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'paused') return { ok: false, error: 'Paused job not found' };
  job.status = 'active';
  return { ok: true, job };
}

/** Cancel an active or paused job without committing infrastructure. */
export function cancelConstructionJob(ctx, jobId) {
  const store = ctx.state.construction;
  if (!store) return { ok: false, error: 'No construction jobs' };
  const idx = store.jobs.findIndex((j) => j.id === jobId && (j.status === 'active' || j.status === 'paused'));
  if (idx < 0) return { ok: false, error: 'Job not found' };
  const [removed] = store.jobs.splice(idx, 1);
  store.canceled++;
  notify(ctx, `Construction canceled: ${removed.label}`, 'info', 'general');
  return { ok: true, job: removed };
}

/** Commit a job immediately (used on natural completion and rush-complete). */
function finishJob(ctx, job) {
  const res = runBuildCommand(ctx, job, false);
  const store = ctx.state.construction;
  if (res.ok) {
    job.elapsedTicks = job.totalTicks;
    job.progress = 1;
    job.status = 'done';
    store.completed++;
    notify(ctx, `Construction completed: ${job.label}`, 'good', 'general');
    if (ctx.emit) ctx.emit('construction', { status: 'completed', job, cost: res.cost });
  } else {
    job.status = 'failed';
    job.error = res.error;
    notify(ctx, `Construction halted (${job.label}): ${res.error}`, 'bad', 'general');
    if (ctx.emit) ctx.emit('construction', { status: 'failed', job, error: res.error });
  }
  // Remove finished/failed job from active list
  store.jobs = store.jobs.filter((j) => j.id !== job.id);
  return res;
}

/** Immediately complete an active/paused job and commit its infrastructure. */
export function rushConstructionJob(ctx, jobId) {
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId && (j.status === 'active' || j.status === 'paused'));
  if (!job) return { ok: false, error: 'Job not found' };
  return finishJob(ctx, job);
}

/** Advance all active construction jobs by one tick, animating crews along job tiles. */
export function constructionTick(ctx) {
  const store = ctx.state.construction;
  if (!store || !store.jobs.length) return;
  // Snapshot array because finishJob removes completed jobs
  const active = store.jobs.filter((j) => j.status === 'active');
  for (const job of active) {
    job.elapsedTicks++;
    job.progress = Math.min(1, job.elapsedTicks / job.totalTicks);
    const prof = CONSTRUCTION_JOB_PROFILES[job.kind] || CONSTRUCTION_JOB_PROFILES.road;
    const pIdx = Math.min(prof.phases.length - 1, Math.floor(job.progress * prof.phases.length));
    job.phase = prof.phases[pIdx];

    const tiles = job.tiles;
    const maxIdx = tiles.length - 1;
    for (const w of job.workers) {
      w.animFrame = (w.animFrame + 1) & 0x3fff;
      if (maxIdx <= 0) continue;
      const spec = CONSTRUCTION_VEHICLES[w.vehicleType] || CONSTRUCTION_VEHICLES.excavator;
      w.progress += spec.speed;
      if (w.progress >= 1) {
        w.progress -= 1;
        if (w.forward) {
          if (w.tileIdx < maxIdx) w.tileIdx++;
          else { w.forward = false; if (w.tileIdx > 0) w.tileIdx--; }
        } else {
          if (w.tileIdx > 0) w.tileIdx--;
          else { w.forward = true; if (w.tileIdx < maxIdx) w.tileIdx++; }
        }
      }
      const nextIdx = w.forward ? Math.min(maxIdx, w.tileIdx + 1) : Math.max(0, w.tileIdx - 1);
      const a = tiles[w.tileIdx], b = tiles[nextIdx];
      w.x = a.x + (b.x - a.x) * w.progress;
      w.y = a.y + (b.y - a.y) * w.progress;
      if (a.x !== b.x || a.y !== b.y) w.dir = dirBetween(a.x, a.y, b.x, b.y);
    }

    if (job.elapsedTicks >= job.totalTicks) {
      finishJob(ctx, job);
    }
  }
}

/** Return summary of queued/active construction jobs and counts. */
export function listConstructionJobs(state) {
  const s = state.construction;
  if (!s) return { jobs: [], completed: 0, canceled: 0 };
  return { jobs: s.jobs, completed: s.completed || 0, canceled: s.canceled || 0 };
}

/** Return all active construction vehicle sprites for rendering on the isometric map. */
export function constructionWorkers(state) {
  const s = state.construction;
  if (!s || !s.jobs.length) return [];
  const out = [];
  for (const job of s.jobs) {
    if (job.status !== 'active' && job.status !== 'paused') continue;
    for (const w of job.workers) {
      out.push({
        id: w.id,
        jobId: job.id,
        kind: job.kind,
        phase: job.phase,
        paused: job.status === 'paused',
        vehicleType: w.vehicleType,
        anim: w.anim,
        x: w.x,
        y: w.y,
        dir: w.dir,
        animFrame: w.animFrame,
      });
    }
  }
  return out;
}
