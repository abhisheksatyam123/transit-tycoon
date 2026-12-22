/**
 * U1a: campaign builder helpers shared by civUnits / civGathering / game and constructionManager (U1b).
 * Villager-only building: a construction job or civ building advances only while an assigned, living player
 * villager is physically present in build range. Pure over `state`; imports nothing from simulation/city/constructionManager.js.
 */
import { hasLineOfSight } from '../units/civSteering.js';
import { issueUnitOrder, getCivUnit } from '../units/civUnits.js';

export const PLAYER_FACTION_ID = 1;
/** Same reach as civGathering BUILD_RANGE. */
export const JOB_BUILD_RANGE = 2.0;
const BANK_SEARCH_RADIUS = 6;
const reachCache = new WeakMap();

/** Find a campaign construction job by id in state.construction.jobs. */
export function findConstructionJob(state, jobId) {
  const jobs = state?.construction?.jobs;
  if (!Array.isArray(jobs) || jobId == null) return null;
  for (let i = 0; i < jobs.length; i++) {
    if (jobs[i] && jobs[i].id === jobId) return jobs[i];
  }
  return null;
}

/** True for jobs still in progress (active or paused). */
export function isJobOpen(job) {
  return !!job && (job.status === 'active' || job.status === 'paused');
}

/** Campaign builder-gated road jobs only (constructionManager sets builderGated for human-owned campaign roads). */
export function isGatedJobOpen(job) {
  return isJobOpen(job) && job.builderGated === true;
}

/**
 * May unit `u` advance civ building `b`? Same faction always; campaign player buildings additionally need a
 * living player villager (no soldiers, monks, or other factions). Skirmish and AI buildings keep the legacy rule.
 */
export function canAdvanceCivBuilding(state, u, b) {
  if (!u || !b || u.factionId !== b.factionId) return false;
  const campaign = !!(state && state.history10k && state.history10k.enabled);
  if (b.factionId === PLAYER_FACTION_ID && campaign) return isPlayerVillager(u);
  return true;
}

/** Living, player-owned villager. */
export function isPlayerVillager(u) {
  if (!u || u.factionId !== PLAYER_FACTION_ID || u.typeId !== 'villager') return false;
  if (u.action === 'dead') return false;
  return !(Number.isFinite(u.hp) && u.hp <= 0);
}

function landAt(state, x, y) {
  return hasLineOfSight(state, x, y, x, y, 'land');
}

/** Reachable stand point for one job tile: its centre if land, else the nearest land bank (bridge crossing). */
function reachPointFor(state, tx, ty) {
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  if (landAt(state, cx, cy)) return { x: cx, y: cy };
  let best = null;
  let bestD = Infinity;
  for (let r = 1; r <= BANK_SEARCH_RADIUS && !best; r++) {
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
        const px = tx + ox + 0.5;
        const py = ty + oy + 0.5;
        if (!landAt(state, px, py)) continue;
        const d = Math.hypot(px - cx, py - cy);
        if (d < bestD) {
          bestD = d;
          best = { x: px, y: py };
        }
      }
    }
  }
  return best;
}

/** Cached per job.tiles array: [{x,y}] reach points for each job tile that has a reachable stand point. */
export function jobReachPoints(state, job) {
  if (!job || !Array.isArray(job.tiles)) return [];
  const hit = reachCache.get(job);
  if (hit && hit.tiles === job.tiles && hit.len === job.tiles.length) return hit.points;
  const points = [];
  for (let i = 0; i < job.tiles.length; i++) {
    const t = job.tiles[i];
    if (!t) continue;
    const p = reachPointFor(state, Math.floor(t.x), Math.floor(t.y));
    if (p) points.push(p);
  }
  reachCache.set(job, { tiles: job.tiles, len: job.tiles.length, points });
  return points;
}

/** Nearest reachable stand point to (x,y) for a job: {x,y,d} or null. */
export function nearestJobReach(state, job, x, y) {
  const pts = jobReachPoints(state, job);
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].y - y);
    if (d < bestD) {
      bestD = d;
      best = pts[i];
    }
  }
  return best ? { x: best.x, y: best.y, d: bestD } : null;
}

/**
 * Assigned, alive player villagers physically present at a job: targetJobId === job.id, action 'build',
 * and within JOB_BUILD_RANGE of a reachable stand point. This is the only presence signal (U1b reads it).
 */
export function presentJobBuilders(state, job) {
  if (!job || !Array.isArray(state?.civUnits)) return [];
  const out = [];
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.targetJobId !== job.id || u.action !== 'build' || !isPlayerVillager(u)) continue;
    const near = nearestJobReach(state, job, u.x, u.y);
    if (near && near.d <= JOB_BUILD_RANGE) out.push(u);
  }
  return out;
}

/**
 * Assign player villagers to a job through the existing order path (issueUnitOrder, type 'build', jobId).
 * Non-player, dead or unknown ids are ignored. Returns the number of units ordered.
 */
export function assignJobBuilders(state, job, builderIds) {
  if (!job || !Array.isArray(builderIds) || !isGatedJobOpen(job)) return 0;
  const ids = [];
  for (let i = 0; i < builderIds.length; i++) {
    const u = getCivUnit(state, builderIds[i]);
    if (isPlayerVillager(u)) ids.push(u.id);
  }
  if (!ids.length) return 0;
  return issueUnitOrder(state, ids, { type: 'build', jobId: job.id });
}

/**
 * A villager whose job was finished or cancelled goes back to the oldest active job he was also assigned to.
 * Without this, queueing a second road took every builder off the first one for good.
 */
export function resumeEarlierJob(state, u) {
  const jobs = state?.construction?.jobs;
  if (!Array.isArray(jobs) || !isPlayerVillager(u)) return;
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    if (isGatedJobOpen(j) && j.status === 'active' && j.builderIds?.includes(u.id) && nearestJobReach(state, j, u.x, u.y)) {
      assignJobBuilders(state, j, [u.id]);
      return;
    }
  }
}
