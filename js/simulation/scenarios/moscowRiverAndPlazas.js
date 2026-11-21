/**
 * Moscow scenario extensions: Moskva River passenger ferries and ring-road 3x3 roundabouts.
 * Pure, deterministic simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { DIRS } from '../constants.js';
import { inBounds } from '../map.js';
import { shipPassable, shipStepOk } from '../shipPath.js';
import { buildRoundaboutSized } from '../trafficPrefabs.js';
import { objectBlocks } from '../trackRules.js';
import { SHIP_MODELS } from '../../config/ships.js';

/** Passenger ferry modelId from vehicles/ships config. */
export const MOSCOW_FERRY_MODEL_ID = (
  SHIP_MODELS.find((m) => m.kind === 'ship' && Array.isArray(m.cargos) && m.cargos.includes('PASS'))
  || { id: 'ship_ferry' }
).id;

export const DEFAULT_RIVER_RADIUS = 90;
export const DEFAULT_DOCK_MIN_SPACING = 14;
export const DEFAULT_MAX_DOCKS = 4;
export const DEFAULT_FERRY_COUNT = 2;

export const DEFAULT_MAX_ROUNDABOUTS = 5;
export const DEFAULT_ROUNDABOUT_MIN_SPACING = 24;

/** Resolve Kremlin anchor with deterministic center fallback. */
function resolveAnchor(map, kremlin) {
  return {
    x: kremlin && Number.isFinite(kremlin.x) ? kremlin.x : Math.floor(map.width / 2),
    y: kremlin && Number.isFinite(kremlin.y) ? kremlin.y : Math.floor(map.height / 2),
  };
}

/**
 * Deterministically select up to `maxCount` dock sites from `candidates` spaced at least
 * `minSpacing` tiles apart, maximizing spread along the water channel.
 */
function pickSpacedDocks(candidates, kx, ky, minSpacing, maxCount) {
  if (candidates.length < 2) return [];
  let sumX = 0;
  let sumY = 0;
  for (const c of candidates) {
    sumX += c.x;
    sumY += c.y;
  }
  const cx = sumX / candidates.length;
  const cy = sumY / candidates.length;

  // Start at the candidate farthest from the component centroid (deterministic endpoint).
  let first = candidates[0];
  let bestD = -1;
  for (const c of candidates) {
    const d = Math.hypot(c.x - cx, c.y - cy);
    if (
      d > bestD + 1e-9
      || (Math.abs(d - bestD) <= 1e-9 && (c.y < first.y || (c.y === first.y && c.x < first.x)))
    ) {
      bestD = d;
      first = c;
    }
  }

  const picked = [first];
  while (picked.length < maxCount) {
    let best = null;
    let bestMinDist = -1;
    let bestKremlinDist = Infinity;
    for (const c of candidates) {
      let minDist = Infinity;
      for (const p of picked) {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < minDist) minDist = d;
      }
      if (minDist < minSpacing) continue;
      const kd = Math.hypot(c.x - kx, c.y - ky);
      if (
        minDist > bestMinDist + 1e-9
        || (Math.abs(minDist - bestMinDist) <= 1e-9 && (
          kd < bestKremlinDist - 1e-9
          || (Math.abs(kd - bestKremlinDist) <= 1e-9 && (!best || c.y < best.y || (c.y === best.y && c.x < best.x)))
        ))
      ) {
        best = c;
        bestMinDist = minDist;
        bestKremlinDist = kd;
      }
    }
    if (!best) break;
    picked.push(best);
  }

  if (picked.length < 2) return [];

  // Order picked piers into a smooth chain along the river (nearest-neighbor from one end).
  const remaining = picked.slice().sort((a, b) => (a.x + a.y) - (b.x + b.y) || a.y - b.y || a.x - b.x);
  const ordered = [remaining.shift()];
  while (remaining.length > 0) {
    const cur = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.hypot(remaining[i].x - cur.x, remaining[i].y - cur.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Scan tiles near the Moskva River around the Kremlin / Gorky Park / Luzhniki / Moscow City
 * (within ~90 tiles of `kremlin`) for valid dockable bank sites on a single connected water body,
 * place up to 3-4 well-spaced river piers (>= 14 tiles apart) and 1 ship depot on adjacent water,
 * buy 2 passenger ferries, assign them the river pier orders, and start them.
 *
 * Gracefully skips if no valid bank/water depot is found (never throws).
 *
 * @param {object} game Game instance
 * @param {{x:number,y:number}|null|undefined} kremlin
 * @param {string[]} [log]
 * @returns {{docks:{x:number,y:number,stationId:number}[], ferries:{id:number,modelId:string,depotId:number}[], depotId:number|null}}
 */
export function buildMoskvaRiverFerries(game, kremlin, log = []) {
  const empty = { docks: [], ferries: [], depotId: null };
  try {
    if (!game || !game.state || !game.state.map || typeof game.buildDock !== 'function' || typeof game.buildShipDepot !== 'function') {
      return empty;
    }
    const { map } = game.state;
    const W = map.width;
    const H = map.height;
    if (!W || !H || !Array.isArray(map.tiles)) return empty;

    const anchor = resolveAnchor(map, kremlin);
    const kx = anchor.x;
    const ky = anchor.y;
    const radius = DEFAULT_RIVER_RADIUS;
    const floodRadius = radius + 12;

    const x0 = Math.max(0, Math.floor(kx - radius));
    const x1 = Math.min(W - 1, Math.ceil(kx + radius));
    const y0 = Math.max(0, Math.floor(ky - radius));
    const y1 = Math.min(H - 1, Math.ceil(ky + radius));

    const visited = new Uint8Array(W * H);
    let bestComp = null;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (Math.hypot(x - kx, y - ky) > radius) continue;
        const startIdx = y * W + x;
        if (visited[startIdx] || !shipPassable(map, startIdx)) continue;

        // BFS over this connected water body (within floodRadius of Kremlin)
        const queue = [startIdx];
        visited[startIdx] = 1;
        let minDistToKremlin = Infinity;

        for (let qi = 0; qi < queue.length; qi++) {
          const idx = queue[qi];
          const cx = idx % W;
          const cy = (idx - cx) / W;
          const d = Math.hypot(cx - kx, cy - ky);
          if (d < minDistToKremlin) minDistToKremlin = d;

          for (const dir of DIRS) {
            const nx = cx + dir.dx;
            const ny = cy + dir.dy;
            if (!inBounds(map, nx, ny)) continue;
            const nIdx = ny * W + nx;
            if (visited[nIdx]) continue;
            if (Math.hypot(nx - kx, ny - ky) > floodRadius) continue;
            if (!shipPassable(map, nIdx) || !shipStepOk(map, idx, nIdx)) continue;
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }

        // Collect valid dockable bank tiles and valid ship depot tiles on this component
        const bankSeen = new Set();
        const bankCandidates = [];
        const depotCandidates = [];

        for (let qi = 0; qi < queue.length; qi++) {
          const idx = queue[qi];
          const wx = idx % W;
          const wy = (idx - wx) / W;
          if (Math.hypot(wx - kx, wy - ky) > radius) continue;

          const depotDry = game.buildShipDepot(wx, wy, { dryRun: true });
          if (depotDry && depotDry.ok) {
            depotCandidates.push({ x: wx, y: wy });
          }

          for (const dir of DIRS) {
            const bx = wx + dir.dx;
            const by = wy + dir.dy;
            if (!inBounds(map, bx, by)) continue;
            if (Math.hypot(bx - kx, by - ky) > radius) continue;
            const bIdx = by * W + bx;
            if (bankSeen.has(bIdx)) continue;
            bankSeen.add(bIdx);
            const dockDry = game.buildDock(bx, by, { dryRun: true });
            if (dockDry && dockDry.ok) {
              bankCandidates.push({ x: bx, y: by });
            }
          }
        }

        if (bankCandidates.length < 2 || depotCandidates.length < 1) continue;

        const picked = pickSpacedDocks(
          bankCandidates,
          kx,
          ky,
          DEFAULT_DOCK_MIN_SPACING,
          DEFAULT_MAX_DOCKS,
        );
        if (picked.length < 2) continue;

        const score = picked.length * 40 - minDistToKremlin + Math.min(20, queue.length * 0.1);
        const cand = {
          score,
          minDistToKremlin,
          picked,
          depotCandidates,
        };

        if (
          !bestComp
          || cand.score > bestComp.score + 1e-9
          || (Math.abs(cand.score - bestComp.score) <= 1e-9 && cand.minDistToKremlin < bestComp.minDistToKremlin)
        ) {
          bestComp = cand;
        }
      }
    }

    if (!bestComp) {
      if (Array.isArray(log)) {
        log.push('ferries: no suitable connected Moskva River dock/depot stretch found; skipped');
      }
      return empty;
    }

    const docks = [];
    const stationIds = new Set();
    for (const p of bestComp.picked) {
      const res = game.buildDock(p.x, p.y);
      if (res && res.ok && !stationIds.has(res.stationId)) {
        stationIds.add(res.stationId);
        docks.push({ x: p.x, y: p.y, stationId: res.stationId });
      }
    }

    if (docks.length < 2) {
      if (Array.isArray(log)) {
        log.push(`ferries: placed only ${docks.length} river pier(s); skipping ferry launch`);
      }
      return { docks, ferries: [], depotId: null };
    }

    // Place 1 ship depot on adjacent water near the first dock
    const firstDock = docks[0];
    const sortedDepots = bestComp.depotCandidates.slice().sort((a, b) => {
      const da = Math.hypot(a.x - firstDock.x, a.y - firstDock.y);
      const db = Math.hypot(b.x - firstDock.x, b.y - firstDock.y);
      return (da - db) || (a.y - b.y) || (a.x - b.x);
    });

    let depotId = null;
    for (const dep of sortedDepots) {
      const res = game.buildShipDepot(dep.x, dep.y);
      if (res && res.ok) {
        depotId = res.depotId;
        break;
      }
    }

    if (depotId == null) {
      if (Array.isArray(log)) {
        log.push(`ferries: placed ${docks.length} river piers but could not place a ship depot`);
      }
      return { docks, ferries: [], depotId: null };
    }

    const orders = docks.map((d) => ({ stationId: d.stationId, full: false }));
    const ferries = [];
    for (let k = 0; k < DEFAULT_FERRY_COUNT; k++) {
      const buy = game.buyVehicle(depotId, { modelId: MOSCOW_FERRY_MODEL_ID });
      if (!buy || !buy.ok || !buy.vehicle) break;
      const vid = buy.vehicle.id;
      const route = k % 2 === 1 ? orders.slice().reverse() : orders;
      game.setOrders(vid, route);
      game.startVehicle(vid);
      ferries.push({ id: vid, modelId: buy.vehicle.modelId || MOSCOW_FERRY_MODEL_ID, depotId });
    }

    if (Array.isArray(log)) {
      log.push(
        `ferries: placed ${docks.length} Moskva River piers, ship depot #${depotId}, and ${ferries.length} passenger ferries (${MOSCOW_FERRY_MODEL_ID})`,
      );
    }

    return { docks, ferries, depotId };
  } catch (_) {
    return empty;
  }
}

/** True when a 3x3 patch centered at (cx, cy) is clear of water, buildings, rail, tunnels, objects, and existing roundabouts. */
function isClear3x3(map, cx, cy) {
  const W = map.width;
  const H = map.height;
  if (cx < 2 || cy < 2 || cx >= W - 2 || cy >= H - 2) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.tiles[(cy + dy) * W + (cx + dx)];
      if (
        !t
        || t.terrain === 'water'
        || t.building
        || t.rail
        || t.tunnel
        || t.roundabout
        || t.roundaboutIsland
        || t.interchange
        || objectBlocks(t)
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Clear stale road bits on the 4 cardinal ring tiles that previously pointed into the
 * now-island center tile (preventing half-linked road diagnostics), and clear stale signalConfig.
 */
function sanitize3x3Roundabout(map, cx, cy) {
  const W = map.width;
  map.tiles[(cy - 1) * W + cx].road &= ~4; // N ring tile: clear S bit into center
  map.tiles[cy * W + (cx + 1)].road &= ~8; // E ring tile: clear W bit into center
  map.tiles[(cy + 1) * W + cx].road &= ~1; // S ring tile: clear N bit into center
  map.tiles[cy * W + (cx - 1)].road &= ~2; // W ring tile: clear E bit into center
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.tiles[(cy + dy) * W + (cx + dx)];
      if (t && t.signalConfig) delete t.signalConfig;
    }
  }
}

/** Invoke `buildRoundaboutSized(state, null, cx, cy, 3)` as free scenario placement. */
function buildFreeRoundabout3x3(state, cx, cy) {
  const hadSettings = Object.prototype.hasOwnProperty.call(state, 'settings') && state.settings != null;
  const prevSettings = state.settings;
  const hadInf = hadSettings && Object.prototype.hasOwnProperty.call(state.settings, 'infiniteMoney');
  const prevInf = hadSettings ? state.settings.infiniteMoney : undefined;

  try {
    if (!hadSettings) {
      state.settings = { infiniteMoney: true };
    } else {
      state.settings.infiniteMoney = true;
    }
    return buildRoundaboutSized(state, null, cx, cy, 3);
  } finally {
    if (!hadSettings) {
      if (prevSettings === undefined) delete state.settings;
      else state.settings = prevSettings;
    } else if (!hadInf) {
      delete state.settings.infiniteMoney;
    } else {
      state.settings.infiniteMoney = prevInf;
    }
  }
}

/**
 * Scan Moscow's road network for up to 5 well-spaced (>= 24 tiles apart) open 3x3 patches
 * adjacent to major roads/avenues or existing 4-way non-landmark, non-tunnel road junctions
 * without buildings in the 3x3 footprint, and build 3x3 roundabouts via `buildRoundaboutSized`.
 *
 * @param {object} state
 * @param {{x:number,y:number}|null|undefined} kremlin
 * @param {string[]} [log]
 * @returns {{roundabouts:{cx:number,cy:number,size:number,tiles:{x:number,y:number}[]}[]}}
 */
export function buildMoscowRingRoundabouts(state, kremlin, log = []) {
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles) || !map.width || !map.height) {
    return { roundabouts: [] };
  }

  const W = map.width;
  const H = map.height;
  const anchor = resolveAnchor(map, kremlin);
  const kx = anchor.x;
  const ky = anchor.y;

  const candidates = [];

  for (let cy = 2; cy <= H - 3; cy++) {
    for (let cx = 2; cx <= W - 3; cx++) {
      const center = map.tiles[cy * W + cx];
      const isFourWay = center && center.road === 15;

      // Quick approach check before full 3x3 scan
      const outerN = map.tiles[(cy - 2) * W + cx];
      const outerE = map.tiles[cy * W + (cx + 2)];
      const outerS = map.tiles[(cy + 2) * W + cx];
      const outerW = map.tiles[cy * W + (cx - 2)];
      const outers = [outerN, outerE, outerS, outerW];

      let roadApproaches = 0;
      let majorApproaches = 0;
      let hasHighway = !!(center && center.highway);
      let hasAvenue = !!(center && center.avenue);

      for (const ot of outers) {
        if (ot && ot.road && !ot.tunnel && !ot.building) {
          roadApproaches++;
          if (ot.highway || ot.avenue) majorApproaches++;
          if (ot.highway) hasHighway = true;
          if (ot.avenue) hasAvenue = true;
        }
      }

      if (!isFourWay && majorApproaches === 0) continue;
      if (!isClear3x3(map, cx, cy)) continue;

      const dist = Math.hypot(cx - kx, cy - ky);
      let score = 0;
      if (isFourWay) score += 500;
      if (hasHighway) score += 350;
      if (hasAvenue) score += 250;
      score += roadApproaches * 60 + majorApproaches * 40;
      // Favor ring-road band around the Kremlin while remaining valid on smaller grids
      score += Math.max(0, 140 - Math.abs(dist - 48) * 1.5);

      candidates.push({ cx, cy, dist, score });
    }
  }

  candidates.sort((a, b) => (
    (b.score - a.score)
    || (a.dist - b.dist)
    || (a.cy - b.cy)
    || (a.cx - b.cx)
  ));

  const roundabouts = [];
  for (const cand of candidates) {
    if (roundabouts.length >= DEFAULT_MAX_ROUNDABOUTS) break;
    let tooClose = false;
    for (const prev of roundabouts) {
      if (Math.hypot(cand.cx - prev.cx, cand.cy - prev.cy) < DEFAULT_ROUNDABOUT_MIN_SPACING) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    if (!isClear3x3(map, cand.cx, cand.cy)) continue;

    const res = buildFreeRoundabout3x3(state, cand.cx, cand.cy);
    if (res && res.ok) {
      sanitize3x3Roundabout(map, cand.cx, cand.cy);
      roundabouts.push({ cx: cand.cx, cy: cand.cy, size: 3, tiles: res.tiles });
    }
  }

  if (Array.isArray(log)) {
    log.push(`roundabouts: placed ${roundabouts.length} Moscow ring-road 3x3 roundabouts`);
  }

  return { roundabouts };
}
