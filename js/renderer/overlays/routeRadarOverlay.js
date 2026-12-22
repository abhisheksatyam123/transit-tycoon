/**
 * Unified Transport Route Radar overlay: glowing dashed route lines with direction chevrons for every active
 * radar lens (renderer.activeRadarLenses) plus an emphasised loop for the selected vehicle.
 */
import { getEraRadarLenses, getEraSpecForState } from '../../config/progression/eraRegistry.js';
import { tileToScreen, HALF_W, HALF_H } from '../core/iso.js';
import { CIV_BUILDING_BY_ID } from '../../config/civ/civUnits.js';

const KIND_VEHICLES = {
  road: ['road', 'cart', 'truck', 'bus', 'autonomous', 'wagon', 'chariot'],
  supply: ['road', 'cart', 'truck', 'autonomous'],
  conduit: ['road', 'truck', 'autonomous'],
  utility: ['road', 'truck', 'autonomous'],
  canal: ['ship', 'barge', 'boat'],
  water: ['ship', 'barge', 'boat'],
  ship: ['ship', 'barge', 'galleon', 'boat'],
  rail: ['train', 'steam', 'diesel', 'rail', 'engine'],
  maglev: ['train', 'maglev', 'rail', 'engine'],
  air: ['aircraft', 'drone', 'air'],
  defense: [],
};
export const SUPPORTED_ROUTE_KINDS = Object.freeze(Object.keys(KIND_VEHICLES));

function vehicleKinds(v) {
  return [v?.kind, v?.type, v?.vehicleType, v?.mode, v?.modelId]
    .filter((s) => typeof s === 'string')
    .map((s) => s.toLowerCase());
}

/** @returns {boolean} whether vehicle v belongs to the routeKind */
export function vehicleMatchesKind(v, routeKind) {
  const allowed = KIND_VEHICLES[routeKind];
  if (!allowed) return false;
  return vehicleKinds(v).some((k) => allowed.some((a) => k === a || k.includes(a)));
}

/** Resolve active lens ids to [{id, routeKind, color}]. */
export function resolveActiveLenses(renderer, state) {
  const out = [];
  const set = renderer?.activeRadarLenses;
  if (!set || !set.size) return out;
  let lenses = [];
  try {
    lenses = getEraRadarLenses(getEraSpecForState(state || {}).index) || [];
  } catch {
    lenses = [];
  }
  for (const id of set) {
    // Current era only: ids from other eras are stale (the HUD filters the same way).
    const l = lenses.find((x) => x.id === id);
    if (l && l.routeKind) out.push({ id: l.id, routeKind: l.routeKind, color: l.color || '#ffffff' });
  }
  return out;
}

/** Ordered tile points of a vehicle's order loop (stations / explicit x,y waypoints). */
export function vehicleRoutePoints(state, v) {
  const pts = [];
  const orders = Array.isArray(v?.orders) ? v.orders : [];
  const stations = Array.isArray(state?.stations) ? state.stations : [];
  for (const o of orders) {
    if (!o) continue;
    let p = null;
    if (o.stationId != null) {
      const st = stations.find((s) => s && s.id === o.stationId);
      if (st && Number.isFinite(st.x) && Number.isFinite(st.y)) p = { x: st.x, y: st.y };
    } else if (Number.isFinite(o.x) && Number.isFinite(o.y)) {
      p = { x: o.x, y: o.y };
    }
    if (p) pts.push(p);
  }
  return pts;
}

/** True when the vehicle cannot follow its route (lost / blocked). */
export function vehicleRouteBroken(v) {
  return !!v && (v.state === 'lost' || v.state === 'blocked');
}

/** Remaining active path tiles of a healthy vehicle, downsampled (<= ~24 points). */
export function vehiclePathPoints(v) {
  const path = Array.isArray(v?.path) ? v.path : [];
  const from = Math.max(0, v?.pathIndex || 0);
  const tiles = path.slice(from).filter((q) => q && Number.isFinite(q.x) && Number.isFinite(q.y));
  if (tiles.length < 2) return tiles.map((q) => ({ x: q.x, y: q.y }));
  const step = Math.max(1, Math.ceil(tiles.length / 24));
  const out = [];
  for (let i = 0; i < tiles.length; i += step) out.push({ x: tiles[i].x, y: tiles[i].y });
  const last = tiles[tiles.length - 1];
  if (out[out.length - 1].x !== last.x || out[out.length - 1].y !== last.y) out.push({ x: last.x, y: last.y });
  return out;
}

function drawBrokenPath(ctx, pts, phase) {
  if (pts.length >= 2) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineWidth = 3; ctx.globalAlpha = 0.95;
    ctx.setLineDash([6, 6]); ctx.lineDashOffset = -phase; ctx.strokeStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke(); ctx.restore();
  }
  const p = pts.length ? pts[pts.length - 1] : null;
  if (!p) return;
  // Dark disk and bright rim back a 20px X for contrast over every terrain.
  ctx.save(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fillStyle = '#111827'; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = '#ff3434'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(p.x - 7, p.y - 7); ctx.lineTo(p.x + 7, p.y + 7);
  ctx.moveTo(p.x + 7, p.y - 7); ctx.lineTo(p.x - 7, p.y + 7); ctx.stroke(); ctx.restore();
}

const lastRoutedLeg = new WeakMap(); // vehicle -> {path, sig, pts}: last traversable geometry (no per-frame pathfinding)

function ordersSig(v) {
  const o = Array.isArray(v?.orders) ? v.orders : [];
  return o.map((q) => (q ? (q.stationId != null ? 's' + q.stationId : q.x + ',' + q.y) + (q.type || q.kind || '') : '-')).join('|');
}

/**
 * Tile the vehicle is on. The sim sets v.tx/v.ty on every step (movement.js:326,542) and on depot spawn
 * (vehicles.js:273); a lost vehicle keeps them (replan only changes state, movement.js:186). Fallbacks mirror
 * getVehicleSegments (vehicles.js:346).
 */
export function vehicleAnchorPoint(v) {
  const cur = Array.isArray(v?.path) ? v.path[Math.max(0, v.pathIndex || 0)] : null;
  for (const q of [{ x: v?.tx, y: v?.ty }, cur, v?.history?.[0]]) {
    if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) return { x: q.x, y: q.y };
  }
  return null;
}

/**
 * Healthy-route geometry: live leg; else (road, 2-stop loop, unchanged orders, vehicle at a leg end) the remembered
 * routed leg; else nothing. Road vehicles never get a straight stop chord (it crosses water); other modes keep it.
 */
export function resolveRouteGeometry(state, v, selected = false) {
  const leg = vehiclePathPoints(v);
  const isRoad = v?.kind === 'road';
  if (!isRoad) return { points: leg.length >= 2 ? leg : vehicleRoutePoints(state, v), chord: leg.length < 2 };
  if (vehicleRouteBroken(v)) { lastRoutedLeg.delete(v); return { points: [], chord: false }; }
  if (leg.length >= 2) {
    if (v.path.length >= 2 && lastRoutedLeg.get(v)?.path !== v.path) {
      const full = vehiclePathPoints({ path: v.path, pathIndex: 0 });
      if (full.length >= 2) lastRoutedLeg.set(v, { path: v.path, sig: ordersSig(v), pts: full });
    }
    return { points: leg, chord: false };
  }
  const mem = lastRoutedLeg.get(v);
  const at = vehicleAnchorPoint(v);
  const n = Array.isArray(v.orders) ? v.orders.length : 0;
  if (mem && at && n === 2 && mem.sig === ordersSig(v)) {
    const a = mem.pts[0], z = mem.pts[mem.pts.length - 1];
    if ((a.x === at.x && a.y === at.y) || (z.x === at.x && z.y === at.y)) return { points: mem.pts.slice(), chord: false };
  }
  if (mem) lastRoutedLeg.delete(v); // stale (orders edited / 3+ stops / vehicle elsewhere): suppress rather than lie
  return { points: [], chord: false };
}

function drawVehicleRoute(renderer, ctx, state, cam, v, color, o) {
  if (vehicleRouteBroken(v)) {
    // Mark where the vehicle is stranded; the remaining path (if any) is context, not the marker position.
    const leg = vehiclePathPoints(v);
    const at = vehicleAnchorPoint(v);
    const pts = at ? [...leg.filter((p) => p.x !== at.x || p.y !== at.y), at] : leg;
    drawBrokenPath(ctx, pts.map((p) => toScreen(renderer, cam, p)), o.phase);
    return;
  }
  const { points, chord } = resolveRouteGeometry(state, v, !!o.closeLoop);
  if (o.closeLoop && chord && points.length > 2) points.push(points[0]);
  drawPath(ctx, points.map((p) => toScreen(renderer, cam, p)), color, o);
}

function toScreen(renderer, cam, p) {
  let c;
  if (typeof renderer.tileCenterScreen === 'function') c = renderer.tileCenterScreen(p.x, p.y);
  else c = tileToScreen(p.x, p.y, 0);
  return cam && typeof cam.worldToScreen === 'function' ? cam.worldToScreen(c.x, c.y) : c;
}

function playerId(state) {
  return state?.civFactions?.find?.((f) => f?.isPlayer)?.id ?? 1;
}

const MAX_CIV_LINES = 60;
const MAX_PERIMETER_BUILDINGS = 40;

function buildingDims(b) {
  const def = CIV_BUILDING_BY_ID[b?.typeId];
  const w = Number.isFinite(b?.w) && b.w > 0 ? b.w : (def?.footprint?.w || 1);
  const h = Number.isFinite(b?.h) && b.h > 0 ? b.h : (def?.footprint?.h || 1);
  return { w, h };
}

function bCenter(b) {
  const { w, h } = buildingDims(b);
  return { x: b.x + (w - 1) / 2, y: b.y + (h - 1) / 2 };
}

function getZoomScale(cam) {
  const zoom = cam && Number.isFinite(cam.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  return { zoom, zScale: Math.max(0.75, Math.min(1.6, zoom)) };
}

function hasViewportBounds(cam) {
  return Boolean(cam && Number.isFinite(cam.viewW) && cam.viewW > 0 && Number.isFinite(cam.viewH) && cam.viewH > 0);
}

function segmentOutsideView(cam, a, b, margin = 64) {
  if (!hasViewportBounds(cam)) return false;
  return (
    (a.x < -margin && b.x < -margin) ||
    (a.x > cam.viewW + margin && b.x > cam.viewW + margin) ||
    (a.y < -margin && b.y < -margin) ||
    (a.y > cam.viewH + margin && b.y > cam.viewH + margin)
  );
}

function boxOutsideView(cam, cx, cy, rx, ry, margin = 48) {
  if (!hasViewportBounds(cam)) return false;
  return (
    cx + rx < -margin ||
    cx - rx > cam.viewW + margin ||
    cy + ry < -margin ||
    cy - ry > cam.viewH + margin
  );
}

function acceptsDropoff(b, carryType) {
  const def = CIV_BUILDING_BY_ID[b?.typeId];
  const d = def?.dropoffResources;
  if (!Array.isArray(d) || !d.length) return false;
  return d.includes('all') || (typeof carryType === 'string' && carryType.length > 0 && d.includes(carryType));
}

function drawCasedChevron(ctx, cx, cy, ux, uy, size, casingColor, fillColor, casingWidth) {
  const tipX = cx + ux * size;
  const tipY = cy + uy * size;
  const lx = cx - ux * size * 0.78 - uy * size * 0.92;
  const ly = cy - uy * size * 0.78 + ux * size * 0.92;
  const notchX = cx - ux * size * 0.28;
  const notchY = cy - uy * size * 0.28;
  const rx = cx - ux * size * 0.78 + uy * size * 0.92;
  const ry = cy - uy * size * 0.78 - ux * size * 0.92;

  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(lx, ly);
  ctx.lineTo(notchX, notchY);
  ctx.lineTo(rx, ry);
  ctx.closePath();

  ctx.lineJoin = 'round';
  ctx.strokeStyle = casingColor;
  ctx.lineWidth = casingWidth;
  ctx.stroke();
  ctx.fillStyle = fillColor;
  ctx.fill();
}

function drawGatherSegment(ctx, a, b2, style, phase, zScale) {
  const dx = b2.x - a.x;
  const dy = b2.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!(len >= 4)) return;

  const w = 2.35 * zScale;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b2.x, b2.y);
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Soft colored outer glow
  ctx.setLineDash([]);
  ctx.strokeStyle = style.color;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = w + 5.6 * zScale;
  trace();
  ctx.stroke();

  // 2. High-contrast dark casing
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = w + 2.6 * zScale;
  trace();
  ctx.stroke();

  // 3. Bright animated dashes along travel direction
  ctx.strokeStyle = style.color;
  ctx.globalAlpha = 0.96;
  ctx.lineWidth = w;
  ctx.setLineDash([8 * zScale, 6 * zScale]);
  ctx.lineDashOffset = -phase;
  trace();
  ctx.stroke();

  // 4. Moving inner glint highlights
  ctx.strokeStyle = style.glint;
  ctx.globalAlpha = 0.88;
  ctx.lineWidth = Math.max(1, w * 0.44);
  ctx.setLineDash([3.2 * zScale, 10.8 * zScale]);
  ctx.lineDashOffset = -phase * 1.18;
  trace();
  ctx.stroke();

  ctx.setLineDash([]);

  // 5. Directional cased chevrons pointing villager -> target/dropoff
  if (len >= 16) {
    const ux = dx / len;
    const uy = dy / len;
    const step = 48 * zScale;
    const count = Math.min(5, Math.max(1, Math.floor(len / step)));
    const chevSize = (w + 2.2 * zScale);
    const casingW = Math.max(1.8, 2.2 * zScale);
    ctx.globalAlpha = 0.98;
    for (let k = 0; k < count; k++) {
      const t = ((k + 0.5) / count) * len;
      drawCasedChevron(ctx, a.x + ux * t, a.y + uy * t, ux, uy, chevSize, 'rgba(9, 13, 22, 0.92)', style.glint, casingW);
    }
  }

  // 6. Subtle cased origin pip + crisp isometric target marker
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(a.x, a.y, 2.4 * zScale, 0, Math.PI * 2);
  ctx.fillStyle = style.color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.lineWidth = 1.4 * zScale;
  ctx.stroke();

  const rx = 6.2 * zScale;
  const ry = 3.1 * zScale;
  ctx.beginPath();
  ctx.ellipse(b2.x, b2.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = style.color;
  ctx.globalAlpha = 0.24;
  ctx.fill();
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.lineWidth = 2.6 * zScale;
  ctx.stroke();
  ctx.strokeStyle = style.color;
  ctx.lineWidth = 1.4 * zScale;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(b2.x, b2.y, 2.2 * zScale, 0, Math.PI * 2);
  ctx.fillStyle = style.glint;
  ctx.fill();
}

const GATHER_STYLE = Object.freeze({ color: '#22d3ee', glint: '#ecfeff' });
const HAUL_STYLE = Object.freeze({ color: '#facc15', glint: '#fef9c3' });

/**
 * Cased, glowing, directional gather (cyan) and haul-to-dropoff (gold) routes
 * from actual player villager targets/dropoffs.
 */
export function drawCivGatherRoutes(renderer, ctx, state, cam, phase) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  const res = Array.isArray(state?.civResources) ? state.civResources : [];
  const factionId = playerId(state);
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];

  // Index player buildings and non-depleted resources once per pass (O(B + R)).
  const dropoffs = [];
  const buildingById = new Map();
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || b.factionId !== factionId || !b.completed || (Number.isFinite(b.hp) && b.hp <= 0)) continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    if (b.id != null) buildingById.set(b.id, b);
    if (CIV_BUILDING_BY_ID[b.typeId]?.dropoffResources?.length) {
      dropoffs.push(b);
    }
  }

  const resById = new Map();
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (!r || r.id == null || r.amount <= 0 || !Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
    resById.set(r.id, r);
  }

  const { zScale } = getZoomScale(cam);
  let n = 0;

  for (let i = 0; i < units.length; i++) {
    if (n >= MAX_CIV_LINES) break;
    const u = units[i];
    if (
      !u ||
      u.factionId !== factionId ||
      u.typeId !== 'villager' ||
      u.action === 'dead' ||
      u.action === 'riding' ||
      u.insideBuildingId != null ||
      u.embarkedIn != null ||
      (Number.isFinite(u.hp) && u.hp <= 0) ||
      !Number.isFinite(u.x) ||
      !Number.isFinite(u.y)
    ) {
      continue;
    }

    let target = null;
    let style = GATHER_STYLE;

    if (u.carryAmt > 0 && (u.action === 'haul' || u.targetResourceId == null)) {
      let b = null;
      if (u.targetBuildingId != null) {
        const cand = buildingById.get(u.targetBuildingId);
        if (cand) {
          const def = CIV_BUILDING_BY_ID[cand.typeId];
          if (!def || acceptsDropoff(cand, u.carryType)) b = cand;
        }
      }
      if (!b) {
        let best = Infinity;
        const carryType = u.carryType || 'wood';
        for (let j = 0; j < dropoffs.length; j++) {
          const x = dropoffs[j];
          if (!acceptsDropoff(x, carryType)) continue;
          const c = bCenter(x);
          const dd = Math.hypot(c.x - u.x, c.y - u.y);
          if (dd < best) {
            best = dd;
            b = x;
          }
        }
      }
      if (!b && u.homeBuildingId != null) {
        const home = buildingById.get(u.homeBuildingId);
        if (home && acceptsDropoff(home, u.carryType)) b = home;
      }
      if (b) {
        target = bCenter(b);
        style = HAUL_STYLE;
      }
    } else if (u.targetResourceId != null) {
      const r = resById.get(u.targetResourceId);
      if (r) target = { x: r.x, y: r.y };
    }

    if (!target) continue;
    const a = toScreen(renderer, cam, u);
    const b2 = toScreen(renderer, cam, target);
    if (segmentOutsideView(cam, a, b2)) continue;

    drawGatherSegment(ctx, a, b2, style, phase, zScale);
    n++;
  }

  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/**
 * Resolve actual combat defense range in tiles for a building, without inventing stats.
 * Returns 0 when the building has no attack range (or is disabled/unarmed).
 */
function resolveDefenseRange(b) {
  if (!b) return 0;
  if (Number.isFinite(b.attackRange)) {
    if (b.attackRange <= 0) return 0;
    if (Number.isFinite(b.attack) && b.attack <= 0) return 0;
    return b.attackRange;
  }
  const def = CIV_BUILDING_BY_ID[b.typeId];
  if (def && Number.isFinite(def.attackRange) && def.attackRange > 0) {
    if (Number.isFinite(b.attack) && b.attack <= 0) return 0;
    if (Number.isFinite(def.attack) && def.attack <= 0) return 0;
    return def.attackRange;
  }
  return 0;
}

function drawFootprintBoundary(renderer, ctx, cam, b, phase, strokeColor, alpha, zScale) {
  const { w, h } = buildingDims(b);
  const pad = 0.18;
  const x0 = b.x - 0.5 - pad;
  const y0 = b.y - 0.5 - pad;
  const x1 = b.x + w - 0.5 + pad;
  const y1 = b.y + h - 0.5 + pad;
  const pts = [
    toScreen(renderer, cam, { x: x0, y: y0 }),
    toScreen(renderer, cam, { x: x1, y: y0 }),
    toScreen(renderer, cam, { x: x1, y: y1 }),
    toScreen(renderer, cam, { x: x0, y: y1 }),
  ];

  const minX = Math.min(pts[0].x, pts[1].x, pts[2].x, pts[3].x);
  const maxX = Math.max(pts[0].x, pts[1].x, pts[2].x, pts[3].x);
  const minY = Math.min(pts[0].y, pts[1].y, pts[2].y, pts[3].y);
  const maxY = Math.max(pts[0].y, pts[1].y, pts[2].y, pts[3].y);
  if (boxOutsideView(cam, (minX + maxX) * 0.5, (minY + maxY) * 0.5, (maxX - minX) * 0.5, (maxY - minY) * 0.5)) {
    return;
  }

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Dim footprint fill
  ctx.setLineDash([]);
  ctx.fillStyle = strokeColor;
  ctx.globalAlpha = 0.1 * alpha;
  trace();
  ctx.fill();

  // Outer dark casing + strong dashed footprint border
  ctx.setLineDash([6 * zScale, 4 * zScale]);
  ctx.lineDashOffset = phase * 0.6;
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.85)';
  ctx.globalAlpha = 0.85 * alpha;
  ctx.lineWidth = 4.2 * zScale;
  trace();
  ctx.stroke();

  ctx.strokeStyle = strokeColor;
  ctx.globalAlpha = 0.92 * alpha;
  ctx.lineWidth = 2.1 * zScale;
  trace();
  ctx.stroke();
}

/**
 * Defense perimeter overlay under player military/defense structures (and civic center):
 * - Real attackRange buildings (completed): isometric dim fill + strong double-stroke dashed ellipse.
 * - Buildings without an attackRange (or uncompleted): clear footprint boundary without invented range.
 */
export function drawCivPerimeter(renderer, ctx, state, cam, phase, color) {
  const factionId = playerId(state);
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const mine = blds.filter(
    (b) =>
      b &&
      b.factionId === factionId &&
      (!Number.isFinite(b.hp) || b.hp > 0) &&
      Number.isFinite(b.x) &&
      Number.isFinite(b.y)
  );

  const sel = [];
  const seen = new Set();
  for (let i = 0; i < mine.length; i++) {
    const b = mine[i];
    const cat = CIV_BUILDING_BY_ID[b.typeId]?.category;
    if (cat === 'military' || cat === 'defense') {
      sel.push(b);
      seen.add(b);
    }
  }
  for (let i = 0; i < mine.length; i++) {
    const b = mine[i];
    if (b.typeId === 'civic_center' && b.completed && !seen.has(b)) {
      if (sel.length === 0 || resolveDefenseRange(b) > 0) {
        sel.push(b);
        seen.add(b);
      }
    }
  }
  if (!sel.length) return;

  const { zoom, zScale } = getZoomScale(cam);
  const strokeColor = color || '#ef4444';

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < sel.length && i < MAX_PERIMETER_BUILDINGS; i++) {
    const b = sel[i];
    const completed = Boolean(b.completed);
    const alpha = completed ? 1.0 : 0.45;
    const range = completed ? resolveDefenseRange(b) : 0;

    if (!(range > 0)) {
      drawFootprintBoundary(renderer, ctx, cam, b, phase, strokeColor, alpha, zScale);
      continue;
    }

    const c = toScreen(renderer, cam, bCenter(b));
    // Exact 2:1 isometric projection of a tile-space circle of radius `range`
    const rx = range * Math.SQRT2 * HALF_W * zoom;
    const ry = range * Math.SQRT2 * HALF_H * zoom;
    if (boxOutsideView(cam, c.x, c.y, rx, ry)) continue;

    // 1. Dim translucent coverage fill
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = strokeColor;
    ctx.globalAlpha = 0.08 * alpha;
    ctx.fill();

    // 2. Outer dark casing for crisp contrast on green/brown terrain
    ctx.setLineDash([10 * zScale, 6 * zScale]);
    ctx.lineDashOffset = phase;
    ctx.strokeStyle = 'rgba(9, 13, 22, 0.88)';
    ctx.globalAlpha = 0.86 * alpha;
    ctx.lineWidth = 4.6 * zScale;
    ctx.stroke();

    // 3. Strong primary outer dashed ellipse
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.94 * alpha;
    ctx.lineWidth = 2.4 * zScale;
    ctx.stroke();

    // 4. Inner secondary dashed ellipse (double-stroke perimeter)
    const inset = 5.5 * zScale;
    const rx2 = Math.max(6, rx - inset);
    const ry2 = Math.max(3, ry - inset * 0.5);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rx2, ry2, 0, 0, Math.PI * 2);
    ctx.setLineDash([5 * zScale, 7 * zScale]);
    ctx.lineDashOffset = -phase * 0.7;
    ctx.strokeStyle = '#fee2e2';
    ctx.globalAlpha = 0.78 * alpha;
    ctx.lineWidth = 1.5 * zScale;
    ctx.stroke();

    // 5. Center anchor pip linking structure to its range perimeter
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 4.5 * zScale, 2.25 * zScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = strokeColor;
    ctx.globalAlpha = 0.35 * alpha;
    ctx.fill();
    ctx.strokeStyle = 'rgba(9, 13, 22, 0.85)';
    ctx.globalAlpha = 0.8 * alpha;
    ctx.lineWidth = 1.4 * zScale;
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawPath(ctx, pts, color, o) {
  if (pts.length < 2) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.globalAlpha = o.glowAlpha;
  ctx.lineWidth = o.width + 5;
  trace();
  ctx.stroke();
  ctx.globalAlpha = o.alpha;
  ctx.lineWidth = o.width;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -o.phase;
  trace();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.globalAlpha = 1;
  const size = o.width + 2.5;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 12) continue;
    const ux = dx / len;
    const uy = dy / len;
    const n = Math.max(1, Math.floor(len / 46));
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n) * len;
      const cx = a.x + ux * t;
      const cy = a.y + uy * t;
      ctx.beginPath();
      ctx.moveTo(cx + ux * size, cy + uy * size);
      ctx.lineTo(cx - ux * size - uy * size * 0.8, cy - uy * size + ux * size * 0.8);
      ctx.lineTo(cx - ux * size + uy * size * 0.8, cy - uy * size - ux * size * 0.8);
      ctx.closePath();
      ctx.fill();
    }
  }
}

export function drawRouteRadarOverlay(renderer, ctx, state, timeSec = 0) {
  if (!renderer || !ctx) return;
  const selId = renderer.selectedVehicleId ?? renderer.overlay?.selectedVehicleId ?? null;
  const hasLenses = renderer.activeRadarLenses && renderer.activeRadarLenses.size > 0;
  if (!hasLenses && selId == null) return;
  try {
    const cam = renderer.camera || renderer.cam || null;
    const vehicles = Array.isArray(state?.vehicles) ? state.vehicles : [];
    const phase = (Number(timeSec) || 0) * 14;
    ctx.save();
    for (const lens of resolveActiveLenses(renderer, state)) {
      if (lens.routeKind === 'supply') drawCivGatherRoutes(renderer, ctx, state, cam, phase);
      else if (lens.routeKind === 'defense') drawCivPerimeter(renderer, ctx, state, cam, phase, lens.color);
      for (const v of vehicles) {
        if (!v || v.id === selId || !vehicleMatchesKind(v, lens.routeKind)) continue;
        drawVehicleRoute(renderer, ctx, state, cam, v, lens.color, { width: 1.8, alpha: 0.85, glowAlpha: 0.18, phase });
      }
    }
    if (selId != null) {
      const v = vehicles.find((x) => x && x.id === selId);
      if (v) {
        drawVehicleRoute(renderer, ctx, state, cam, v, '#fff6c2', { width: 3, alpha: 1, glowAlpha: 0.4, phase, closeLoop: true });
      }
    }
    ctx.restore();
  } catch {
    try {
      ctx.restore();
    } catch {
      /* ignore */
    }
  }
}
