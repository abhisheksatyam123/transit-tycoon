/**
 * Twin Parallel Rail Building (2 rails in parallel with opposite one-way directions).
 * Pure deterministic simulation module: zero DOM, zero Math.random.
 */
import { campaignMatch } from '../../progression/campaignMatch.js';
import { sandboxPlan } from '../build/buildPreview.js';
import { COSTS } from '../../../config/transport/costs.js';
import { dirBetween } from '../../core/constants.js';
import { buildLine } from '../build/cmdTrack.js';
import { buildSignal, signalRefusal } from '../signals/signals.js';
import { straightAxis } from '../build/network.js';
import { checkMoney } from '../build/trackRules.js';
import { companyById } from '../../core/owner.js';

function clampUnit(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function perpStep(dx, dy, s) {
  return {
    px: clampUnit(-dy * s),
    py: clampUnit(dx * s),
  };
}

/**
 * Given a tile polyline `path` ([{ x, y }, ...]), compute a clean, 4-connected
 * perpendicular 1-tile-offset parallel companion path `pathB`.
 * @param {{x:number,y:number}[]} path
 * @param {number} [side=1] +1 or -1
 * @returns {{x:number,y:number}[]}
 */
export function offsetParallelPath(path, side = 1) {
  if (!Array.isArray(path) || path.length === 0) return [];
  if (path.length === 1) return [{ x: path[0].x, y: path[0].y }];
  const s = side < 0 ? -1 : 1;
  const raw = [];
  const n = path.length;

  for (let i = 0; i < n; i++) {
    const p = path[i];
    if (i === 0) {
      const dx = clampUnit(path[1].x - p.x);
      const dy = clampUnit(path[1].y - p.y);
      const { px, py } = perpStep(dx, dy, s);
      raw.push({ x: p.x + px, y: p.y + py });
    } else if (i === n - 1) {
      const dx = clampUnit(p.x - path[i - 1].x);
      const dy = clampUnit(p.y - path[i - 1].y);
      const { px, py } = perpStep(dx, dy, s);
      raw.push({ x: p.x + px, y: p.y + py });
    } else {
      const dx1 = clampUnit(p.x - path[i - 1].x);
      const dy1 = clampUnit(p.y - path[i - 1].y);
      const dx2 = clampUnit(path[i + 1].x - p.x);
      const dy2 = clampUnit(path[i + 1].y - p.y);
      const n1 = perpStep(dx1, dy1, s);
      const n2 = perpStep(dx2, dy2, s);
      if (dx1 === dx2 && dy1 === dy2) {
        raw.push({ x: p.x + n1.px, y: p.y + n1.py });
      } else if (dx2 === n1.px && dy2 === n1.py) {
        // Inner bend: turning toward the offset side
        raw.push({ x: p.x + n1.px + n2.px, y: p.y + n1.py + n2.py });
      } else {
        // Outer bend: turning away from the offset side
        raw.push({ x: p.x + n1.px, y: p.y + n1.py });
        raw.push({ x: p.x + n1.px + n2.px, y: p.y + n1.py + n2.py });
        raw.push({ x: p.x + n2.px, y: p.y + n2.py });
      }
    }
  }

  // Deduplicate consecutive identical points & fill any diagonal/corner jump
  const out = [];
  for (const pt of raw) {
    if (out.length === 0) {
      out.push(pt);
      continue;
    }
    const prev = out[out.length - 1];
    if (pt.x === prev.x && pt.y === prev.y) continue;
    const dist = Math.abs(pt.x - prev.x) + Math.abs(pt.y - prev.y);
    if (dist > 1) {
      let cx = prev.x;
      let cy = prev.y;
      const sx = pt.x > cx ? 1 : -1;
      const sy = pt.y > cy ? 1 : -1;
      while (cx !== pt.x) {
        cx += sx;
        if (cx !== pt.x || cy !== pt.y) out.push({ x: cx, y: cy });
      }
      while (cy !== pt.y) {
        cy += sy;
        if (cx !== pt.x || cy !== pt.y) out.push({ x: cx, y: cy });
      }
    }
    out.push(pt);
  }

  // Preserve at least 2 distinct tiles if inner-corner collapse shrank a >=2-tile path to 1 tile
  if (out.length === 1 && n >= 2) {
    const setA = new Set(path.map((p) => `${p.x},${p.y}`));
    const pt = out[0];
    const dx0 = clampUnit(path[1].x - path[0].x);
    const dy0 = clampUnit(path[1].y - path[0].y);
    const dx1 = clampUnit(path[n - 1].x - path[n - 2].x);
    const dy1 = clampUnit(path[n - 1].y - path[n - 2].y);
    const cStart = { x: pt.x - dx0, y: pt.y - dy0 };
    const cEnd = { x: pt.x + dx1, y: pt.y + dy1 };
    if (!setA.has(`${cStart.x},${cStart.y}`)) {
      out.unshift(cStart);
    } else if (!setA.has(`${cEnd.x},${cEnd.y}`)) {
      out.push(cEnd);
    } else {
      out.push(cEnd);
    }
  }

  return out;
}

function estimateSignalCount(trackPath, interval) {
  if (!Array.isArray(trackPath) || trackPath.length < 2) return 0;
  let straightIdx = 0;
  let count = 0;
  for (let i = 0; i < trackPath.length; i++) {
    const isEnd = i === 0 || i === trackPath.length - 1;
    const isStraight = isEnd || (
      clampUnit(trackPath[i].x - trackPath[i - 1].x) === clampUnit(trackPath[i + 1].x - trackPath[i].x) &&
      clampUnit(trackPath[i].y - trackPath[i - 1].y) === clampUnit(trackPath[i + 1].y - trackPath[i].y)
    );
    if (!isStraight) continue;
    const place = trackPath.length >= 3
      ? (straightIdx >= 1 && (straightIdx - 1) % interval === 0)
      : (straightIdx % interval === 0);
    if (place) count++;
    straightIdx++;
  }
  return count;
}

/**
 * Build two parallel rail tracks along `path` (Track A) and `offsetParallelPath(path, side)` (Track B),
 * optionally placing opposite-direction one-way block signals along both tracks.
 * @param {{state:object}} ctx
 * @param {{x:number,y:number}[]} path
 * @param {object} [opts]
 * @returns {{ok:boolean,cost:number,plan:object[],pathA:{x:number,y:number}[],pathB:{x:number,y:number}[],signalsPlaced:number,badTiles?:{x:number,y:number}[],error?:string}}
 */
export function buildTwinRailPath(ctx, path, opts = {}) {
  const { state } = ctx;
  const side = opts.side ?? 1;
  const pathA = Array.isArray(path) ? path : [];
  const pathB = offsetParallelPath(pathA, side);
  const payee = companyById(state, opts.owner ?? null);

  const ax0 = pathA.length ? pathA[0].x : 0;
  const ay0 = pathA.length ? pathA[0].y : 0;
  const ax1 = pathA.length ? pathA[pathA.length - 1].x : 0;
  const ay1 = pathA.length ? pathA[pathA.length - 1].y : 0;
  const bx0 = pathB.length ? pathB[0].x : 0;
  const by0 = pathB.length ? pathB[0].y : 0;
  const bx1 = pathB.length ? pathB[pathB.length - 1].x : 0;
  const by1 = pathB.length ? pathB[pathB.length - 1].y : 0;

  if (opts.dryRun) {
    const resA = buildLine(ctx, 'rail', ax0, ay0, ax1, ay1, { ...opts, dryRun: true, plan: true, path: pathA });
    if (!resA.ok) {
      return { ok: false, error: resA.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: resA.badTiles || [] };
    }
    const resB = buildLine(ctx, 'rail', bx0, by0, bx1, by1, { ...opts, dryRun: true, plan: true, path: pathB });
    if (!resB.ok) {
      return { ok: false, error: resB.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: [...(resA.badTiles || []), ...(resB.badTiles || [])] };
    }
    let estSignals = 0;
    if (opts.autoSignals !== false) {
      const interval = Math.max(1, Math.round(opts.signalInterval ?? 4));
      estSignals = estimateSignalCount(pathA, interval) + estimateSignalCount(pathB, interval);
    }
    const cost = (resA.cost || 0) + (resB.cost || 0) + COSTS.signal * estSignals;
    const money = checkMoney(state, cost, payee || state.company);
    if (money) return { ok: false, error: money.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0 };
    const plan = [...(resA.plan || []), ...(resB.plan || [])];
    return { ok: true, cost, plan, pathA, pathB, signalsPlaced: 0 };
  }

  // Pre-validate both tracks before mutating state
  const dryA = buildLine(ctx, 'rail', ax0, ay0, ax1, ay1, { ...opts, dryRun: true, plan: false, path: pathA });
  if (!dryA.ok) return { ok: false, error: dryA.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: dryA.badTiles || [] };
  const dryB = buildLine(ctx, 'rail', bx0, by0, bx1, by1, { ...opts, dryRun: true, plan: false, path: pathB });
  if (!dryB.ok) return { ok: false, error: dryB.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: [...(dryA.badTiles || []), ...(dryB.badTiles || [])] };
  const preCost = (dryA.cost || 0) + (dryB.cost || 0);
  const money = checkMoney(state, preCost, payee || state.company);
  if (money) return { ok: false, error: money.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0 };

  // the two lines may each queue a paid job: run the whole command on a shadow state first, so a shortage of
  // money or goods for the second line never leaves the first one paid
  if (!opts.preflight && campaignMatch(state)) {
    const pre = sandboxPlan(state, [...pathA, ...pathB], (c) => buildTwinRailPath(c, path, { ...opts, preflight: true }));
    if (!pre.ok) return { ok: false, error: pre.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0 };
  }

  const targetCompany = payee || state.company;
  const savedCash = targetCompany ? targetCompany.cash : undefined;
  const tileSnapshots = new Map();
  if (state.map && Array.isArray(state.map.tiles)) {
    const W = state.map.width;
    const H = state.map.height;
    for (const p of [...pathA, ...pathB]) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = p.x + dx;
          const ny = p.y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const idx = ny * W + nx;
          if (!tileSnapshots.has(idx)) {
            const t = state.map.tiles[idx];
            tileSnapshots.set(idx, t ? { ...t } : t);
          }
        }
      }
    }
  }
  const rollback = () => {
    if (state.map && Array.isArray(state.map.tiles)) {
      for (const [idx, snap] of tileSnapshots) {
        state.map.tiles[idx] = snap ? { ...snap } : snap;
      }
    }
    if (targetCompany && savedCash !== undefined) {
      targetCompany.cash = savedCash;
    }
  };

  const resA = buildLine(ctx, 'rail', ax0, ay0, ax1, ay1, { ...opts, dryRun: false, plan: false, path: pathA });
  if (!resA.ok) {
    rollback();
    return { ok: false, error: resA.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: resA.badTiles || [] };
  }
  const resB = buildLine(ctx, 'rail', bx0, by0, bx1, by1, { ...opts, dryRun: false, plan: false, path: pathB });
  if (!resB.ok) {
    rollback();
    return { ok: false, error: resB.error, cost: 0, plan: [], pathA, pathB, signalsPlaced: 0, badTiles: [...(resA.badTiles || []), ...(resB.badTiles || [])] };
  }

  let totalCost = (resA.cost || 0) + (resB.cost || 0);
  let signalsPlaced = 0;

  if (opts.autoSignals !== false) {
    const interval = Math.max(1, Math.round(opts.signalInterval ?? 4));
    const placeTrackSignals = (trackPath, reverse) => {
      let straightIdx = 0;
      for (let i = 0; i < trackPath.length; i++) {
        const p = trackPath[i];
        const tile = state.map.tiles[p.y * state.map.width + p.x];
        if (!tile || !tile.rail || straightAxis(tile.rail) === null) continue;
        if (signalRefusal(state, p.x, p.y) !== null) continue;
        const place = trackPath.length >= 3
          ? (straightIdx >= 1 && (straightIdx - 1) % interval === 0)
          : (straightIdx % interval === 0);
        if (place) {
          const p0 = i < trackPath.length - 1 ? p : trackPath[i - 1];
          const p1 = i < trackPath.length - 1 ? trackPath[i + 1] : p;
          const dx = clampUnit(p1.x - p0.x);
          const dy = clampUnit(p1.y - p0.y);
          const dir = reverse ? dirBetween(0, 0, -dx, -dy) : dirBetween(0, 0, dx, dy);
          if (dir) {
            const sigRes = buildSignal(ctx, p.x, p.y, { type: 'oneway', dir, owner: opts.owner });
            if (sigRes.ok) {
              totalCost += sigRes.cost || 0;
              signalsPlaced++;
            }
          }
        }
        straightIdx++;
      }
    };
    placeTrackSignals(pathA, false);
    placeTrackSignals(pathB, true);
  }

  return { ok: true, cost: totalCost, plan: [], pathA, pathB, signalsPlaced };
}
