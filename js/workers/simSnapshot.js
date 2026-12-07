/**
 * Zero-Copy Typed-Array Render Snapshot Protocol for the Persistent Simulation Worker.
 * 100% pure deterministic module — ZERO DOM, ZERO side effects.
 *
 * Packs hot per-frame simulation entities (vehicles, completed nation buildings,
 * active nation construction sites) into flat TypedArrays whose underlying ArrayBuffers
 * can be transferred zero-copy across Worker boundaries via `postMessage(msg, transfer)`.
 */
import { NATION_ERA_BUILDINGS } from '../simulation/nationConstruction.js';
import { NATION_ERA_BY_ID } from '../config/nationEras.js';

/** Float32Array stride per vehicle: [id, kindCode, x, y, dir, speed, stateCode]. */
export const SNAPSHOT_VEHICLE_STRIDE = 7;

/** Int32Array stride per building / construction site: [id, buildingCode, x, y, progressMilli]. */
export const SNAPSHOT_BUILDING_STRIDE = 5;

/** Deterministic vehicle kind <-> integer code tables. */
export const VEHICLE_KIND_TO_CODE = Object.freeze({
  train: 1,
  road: 2,
  aircraft: 3,
  ship: 4,
  tram: 5,
});

export const CODE_TO_VEHICLE_KIND = Object.freeze({
  1: 'train',
  2: 'road',
  3: 'aircraft',
  4: 'ship',
  5: 'tram',
});

/** Deterministic vehicle state <-> integer code tables. */
export const VEHICLE_STATE_TO_CODE = Object.freeze({
  depot: 1,
  moving: 2,
  loading: 3,
  stopped: 4,
  broken: 5,
  crashed: 6,
  waiting: 7,
});

export const CODE_TO_VEHICLE_STATE = Object.freeze({
  1: 'depot',
  2: 'moving',
  3: 'loading',
  4: 'stopped',
  5: 'broken',
  6: 'crashed',
  7: 'waiting',
});

const DIR_TO_NUMBER = Object.freeze({
  N: 0,
  NE: 1,
  E: 2,
  SE: 3,
  S: 4,
  SW: 5,
  W: 6,
  NW: 7,
});

/**
 * Deterministic building ID <-> integer code lookup tables built from `NATION_ERA_BUILDINGS`.
 * Codes are 1-indexed so `0` cleanly represents an unknown/missing building type.
 */
const _buildingIdToCode = {};
const _codeToBuildingId = {};
for (let i = 0; i < NATION_ERA_BUILDINGS.length; i++) {
  const b = NATION_ERA_BUILDINGS[i];
  if (!b || !b.id) continue;
  const code = i + 1;
  _buildingIdToCode[b.id] = code;
  _codeToBuildingId[code] = b.id;
}

export const BUILDING_ID_TO_CODE = Object.freeze(_buildingIdToCode);
export const CODE_TO_BUILDING_ID = Object.freeze(_codeToBuildingId);

function toFiniteNumber(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseNumericId(rawId, fallbackIndex) {
  if (typeof rawId === 'number' && Number.isFinite(rawId)) {
    return Math.trunc(rawId);
  }
  if (typeof rawId === 'string') {
    const match = /(\d+)$/.exec(rawId);
    if (match) {
      return parseInt(match[1], 10);
    }
  }
  return fallbackIndex + 1;
}

function encodeDirection(dir) {
  if (typeof dir === 'number' && Number.isFinite(dir)) return dir;
  if (typeof dir === 'string' && Object.prototype.hasOwnProperty.call(DIR_TO_NUMBER, dir)) {
    return DIR_TO_NUMBER[dir];
  }
  return 0;
}

function toProgressMilli(progress, fallbackMilli) {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) {
    return fallbackMilli;
  }
  const clamped = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  return Math.round(clamped * 1000);
}

/**
 * Pack simulation state into flat TypedArrays + scalar HUD telemetry for zero-copy transfer.
 *
 * @param {object} state Game state object
 * @returns {{
 *   snapshot: {
 *     version: number,
 *     vehicleStride: number,
 *     buildingStride: number,
 *     vehicleCount: number,
 *     buildingCount: number,
 *     siteCount: number,
 *     vehicles: Float32Array,
 *     nationBuildings: Int32Array,
 *     nationConstructionSites: Int32Array,
 *     hud: {
 *       tick: number,
 *       day: number,
 *       month: number,
 *       year: number,
 *       speed: number,
 *       nationMode: boolean,
 *       eraIndex: number,
 *       researchPoints: number,
 *       popTotal: number,
 *       popHoused: number,
 *       popUniversity: number,
 *       activeSites: number,
 *       completedBuildings: number,
 *     }
 *   },
 *   transfer: ArrayBuffer[]
 * }}
 */
export function packRenderSnapshot(state) {
  const s = state || {};
  const vehicleList = Array.isArray(s.vehicles) ? s.vehicles : [];
  const buildingList = Array.isArray(s.nationBuildings) ? s.nationBuildings : [];
  const siteList = Array.isArray(s.nationConstructionSites) ? s.nationConstructionSites : [];

  const vehicles = new Float32Array(vehicleList.length * SNAPSHOT_VEHICLE_STRIDE);
  for (let i = 0; i < vehicleList.length; i++) {
    const v = vehicleList[i] || {};
    const base = i * SNAPSHOT_VEHICLE_STRIDE;
    vehicles[base + 0] = parseNumericId(v.id, i);
    vehicles[base + 1] = VEHICLE_KIND_TO_CODE[v.kind] || 0;
    vehicles[base + 2] = toFiniteNumber(v.x, toFiniteNumber(v.tx, 0));
    vehicles[base + 3] = toFiniteNumber(v.y, toFiniteNumber(v.ty, 0));
    vehicles[base + 4] = encodeDirection(v.dir);
    vehicles[base + 5] = toFiniteNumber(v.speed, 0);
    vehicles[base + 6] = VEHICLE_STATE_TO_CODE[v.state] || 0;
  }

  const nationBuildings = new Int32Array(buildingList.length * SNAPSHOT_BUILDING_STRIDE);
  for (let i = 0; i < buildingList.length; i++) {
    const b = buildingList[i] || {};
    const base = i * SNAPSHOT_BUILDING_STRIDE;
    nationBuildings[base + 0] = parseNumericId(b.id, i);
    nationBuildings[base + 1] = BUILDING_ID_TO_CODE[b.buildingId] || 0;
    nationBuildings[base + 2] = Math.trunc(toFiniteNumber(b.x, 0));
    nationBuildings[base + 3] = Math.trunc(toFiniteNumber(b.y, 0));
    nationBuildings[base + 4] = toProgressMilli(b.progress, 1000);
  }

  const nationConstructionSites = new Int32Array(siteList.length * SNAPSHOT_BUILDING_STRIDE);
  for (let i = 0; i < siteList.length; i++) {
    const site = siteList[i] || {};
    const base = i * SNAPSHOT_BUILDING_STRIDE;
    nationConstructionSites[base + 0] = parseNumericId(site.id, i);
    nationConstructionSites[base + 1] = BUILDING_ID_TO_CODE[site.buildingId] || 0;
    nationConstructionSites[base + 2] = Math.trunc(toFiniteNumber(site.x, 0));
    nationConstructionSites[base + 3] = Math.trunc(toFiniteNumber(site.y, 0));
    nationConstructionSites[base + 4] = toProgressMilli(site.progress, 0);
  }

  const nation = s.nation || null;
  const nationMode = Boolean(nation && nation.enabled);
  const eraObj = nation && typeof nation.era === 'string' ? NATION_ERA_BY_ID[nation.era] : null;
  const eraIndex = eraObj ? eraObj.index : 0;
  const pop = s.nationPop || null;

  const hud = {
    tick: Math.trunc(toFiniteNumber(s.tick, 0)),
    day: Math.trunc(toFiniteNumber(s.date && s.date.day, 1)),
    month: Math.trunc(toFiniteNumber(s.date && s.date.month, 0)),
    year: Math.trunc(toFiniteNumber(s.date && s.date.year, 1950)),
    speed: toFiniteNumber(s.speed, 1),
    nationMode,
    eraIndex,
    researchPoints: toFiniteNumber(nation && nation.rp, 0),
    popTotal: Math.trunc(toFiniteNumber(pop && pop.total, 0)),
    popHoused: Math.trunc(toFiniteNumber(pop && pop.housed, 0)),
    popUniversity: Math.trunc(toFiniteNumber(pop && pop.universityEducated, 0)),
    activeSites: siteList.length,
    completedBuildings: buildingList.length,
  };

  const snapshot = {
    version: 1,
    vehicleStride: SNAPSHOT_VEHICLE_STRIDE,
    buildingStride: SNAPSHOT_BUILDING_STRIDE,
    vehicleCount: vehicleList.length,
    buildingCount: buildingList.length,
    siteCount: siteList.length,
    vehicles,
    nationBuildings,
    nationConstructionSites,
    hud,
  };

  const transfer = [
    vehicles.buffer,
    nationBuildings.buffer,
    nationConstructionSites.buffer,
  ];

  return { snapshot, transfer };
}

/**
 * Reconstruct lightweight plain-JS entity arrays and scalar HUD telemetry
 * from a packed render snapshot.
 *
 * @param {object} snapshot Packed render snapshot from `packRenderSnapshot`
 * @returns {{
 *   vehicles: Array<{id:number, kind:string, kindCode:number, x:number, y:number, dir:number, speed:number, state:string, stateCode:number}>,
 *   nationBuildings: Array<{id:number, buildingId:string|null, buildingCode:number, x:number, y:number, progress:number, progressMilli:number}>,
 *   nationConstructionSites: Array<{id:number, buildingId:string|null, buildingCode:number, x:number, y:number, progress:number, progressMilli:number}>,
 *   hud: object
 * }}
 */
export function unpackRenderSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      vehicles: [],
      nationBuildings: [],
      nationConstructionSites: [],
      hud: {
        tick: 0,
        day: 1,
        month: 0,
        year: 1950,
        speed: 1,
        nationMode: false,
        eraIndex: 0,
        researchPoints: 0,
        popTotal: 0,
        popHoused: 0,
        popUniversity: 0,
        activeSites: 0,
        completedBuildings: 0,
      },
    };
  }

  const vStride = snapshot.vehicleStride || SNAPSHOT_VEHICLE_STRIDE;
  const bStride = snapshot.buildingStride || SNAPSHOT_BUILDING_STRIDE;

  const vBuf = snapshot.vehicles;
  const vCount = vBuf && typeof vBuf.length === 'number' ? Math.floor(vBuf.length / vStride) : 0;
  const vehicles = new Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const base = i * vStride;
    const kindCode = Math.trunc(vBuf[base + 1]);
    const stateCode = Math.trunc(vBuf[base + 6]);
    vehicles[i] = {
      id: Math.trunc(vBuf[base + 0]),
      kind: CODE_TO_VEHICLE_KIND[kindCode] || 'unknown',
      kindCode,
      x: vBuf[base + 2],
      y: vBuf[base + 3],
      dir: vBuf[base + 4],
      speed: vBuf[base + 5],
      state: CODE_TO_VEHICLE_STATE[stateCode] || 'unknown',
      stateCode,
    };
  }

  const bBuf = snapshot.nationBuildings;
  const bCount = bBuf && typeof bBuf.length === 'number' ? Math.floor(bBuf.length / bStride) : 0;
  const nationBuildings = new Array(bCount);
  for (let i = 0; i < bCount; i++) {
    const base = i * bStride;
    const buildingCode = bBuf[base + 1];
    const progressMilli = bBuf[base + 4];
    nationBuildings[i] = {
      id: bBuf[base + 0],
      buildingId: CODE_TO_BUILDING_ID[buildingCode] || null,
      buildingCode,
      x: bBuf[base + 2],
      y: bBuf[base + 3],
      progress: progressMilli / 1000,
      progressMilli,
    };
  }

  const sBuf = snapshot.nationConstructionSites;
  const sCount = sBuf && typeof sBuf.length === 'number' ? Math.floor(sBuf.length / bStride) : 0;
  const nationConstructionSites = new Array(sCount);
  for (let i = 0; i < sCount; i++) {
    const base = i * bStride;
    const buildingCode = sBuf[base + 1];
    const progressMilli = sBuf[base + 4];
    nationConstructionSites[i] = {
      id: sBuf[base + 0],
      buildingId: CODE_TO_BUILDING_ID[buildingCode] || null,
      buildingCode,
      x: sBuf[base + 2],
      y: sBuf[base + 3],
      progress: progressMilli / 1000,
      progressMilli,
    };
  }

  const hud = snapshot.hud ? { ...snapshot.hud } : {};

  return {
    vehicles,
    nationBuildings,
    nationConstructionSites,
    hud,
  };
}

/** Float32Array stride per render segment: [vid, partCode, x, y, dir, angOrNaN, fill, flags]. */
export const SNAPSHOT_SEGMENT_STRIDE = 8;

export const SEGMENT_PART_TO_CODE = Object.freeze({
  loco: 1,
  wagon: 2,
  bus: 3,
  truck: 4,
  trolley: 5,
  tram: 6,
  ship: 7,
  aircraft: 8,
  railcar: 9,
});

export const CODE_TO_SEGMENT_PART = Object.freeze({
  1: 'loco',
  2: 'wagon',
  3: 'bus',
  4: 'truck',
  5: 'trolley',
  6: 'tram',
  7: 'ship',
  8: 'aircraft',
  9: 'railcar',
});

/**
 * Pack visible vehicle render segments from a live `Game` into a flat `Float32Array`
 * for zero-copy transfer to the render thread.
 *
 * @param {object} game `Game` instance exposing `state` and `getVehicleSegments(v)`
 * @param {{x0:number,x1:number,y0:number,y1:number}|null} [cullBounds=null]
 * @returns {{ segments: Float32Array, segmentCount: number, transfer: ArrayBuffer[] }}
 */
export function packSegmentSnapshot(game, cullBounds = null) {
  const s = game && game.state;
  const list = s && Array.isArray(s.vehicles) ? s.vehicles : [];
  if (!list.length || typeof game.getVehicleSegments !== 'function') {
    const empty = new Float32Array(0);
    return { segments: empty, segmentCount: 0, transfer: [empty.buffer] };
  }

  let cap = Math.max(64, list.length * 2);
  let buf = new Float32Array(cap * SNAPSHOT_SEGMENT_STRIDE);
  let count = 0;

  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (!v || v.state === 'depot') continue;
    if (
      cullBounds &&
      v.kind !== 'aircraft' &&
      (v.tx < cullBounds.x0 || v.tx > cullBounds.x1 || v.ty < cullBounds.y0 || v.ty > cullBounds.y1)
    ) {
      continue;
    }

    let segs;
    try {
      segs = game.getVehicleSegments(v);
    } catch {
      continue;
    }
    if (!Array.isArray(segs) || !segs.length) continue;

    const vid = parseNumericId(v.id, i);
    const runningBit = v.state === 'running' ? 1 : 0;

    for (let j = 0; j < segs.length; j++) {
      const seg = segs[j];
      if (!seg) continue;
      if (count >= cap) {
        cap *= 2;
        const grown = new Float32Array(cap * SNAPSHOT_SEGMENT_STRIDE);
        grown.set(buf);
        buf = grown;
      }

      const base = count * SNAPSHOT_SEGMENT_STRIDE;
      const hasAng = typeof seg.ang === 'number' && Number.isFinite(seg.ang);
      const loadedBit = seg.loaded ? 2 : 0;
      const hasAngBit = hasAng ? 4 : 0;
      const articVal = seg.artic ? (Math.trunc(seg.artic) & 0x0f) : 0;
      const isArticBit = seg.artic ? 8 : 0;
      const flags = runningBit | loadedBit | hasAngBit | isArticBit | (articVal << 4);
      const fill = seg.fill !== undefined ? toFiniteNumber(seg.fill, 0) : (seg.loaded ? 1 : 0);

      buf[base + 0] = vid;
      buf[base + 1] = SEGMENT_PART_TO_CODE[seg.part] || 0;
      buf[base + 2] = toFiniteNumber(seg.x, 0);
      buf[base + 3] = toFiniteNumber(seg.y, 0);
      buf[base + 4] = encodeDirection(seg.dir);
      buf[base + 5] = hasAng ? seg.ang : (seg.part === 'aircraft' ? toFiniteNumber(seg.alt, toFiniteNumber(v.alt, 0)) : Number.NaN);
      buf[base + 6] = fill;
      buf[base + 7] = flags;
      count++;
    }
  }

  const segments = count === cap ? buf : buf.slice(0, count * SNAPSHOT_SEGMENT_STRIDE);
  return {
    segments,
    segmentCount: count,
    transfer: [segments.buffer],
  };
}

/**
 * Unpack a flat segment `Float32Array` back into lightweight render segment objects.
 *
 * @param {Float32Array} segments
 * @param {number} [segmentCount]
 * @returns {Array<object>}
 */
export function unpackSegmentSnapshot(segments, segmentCount) {
  if (!segments || typeof segments.length !== 'number') return [];
  const total = Number.isInteger(segmentCount)
    ? Math.min(segmentCount, Math.floor(segments.length / SNAPSHOT_SEGMENT_STRIDE))
    : Math.floor(segments.length / SNAPSHOT_SEGMENT_STRIDE);
  const out = new Array(total);
  for (let i = 0; i < total; i++) {
    const base = i * SNAPSHOT_SEGMENT_STRIDE;
    const partCode = Math.trunc(segments[base + 1]);
    const part = CODE_TO_SEGMENT_PART[partCode] || 'unknown';
    const flags = Math.trunc(segments[base + 7]);
    const running = (flags & 1) !== 0;
    const loaded = (flags & 2) !== 0;
    const hasAng = (flags & 4) !== 0;
    const isArtic = (flags & 8) !== 0;
    const artic = isArtic ? ((flags >> 4) & 0x0f) : 0;
    const val5 = segments[base + 5];
    out[i] = {
      vid: Math.trunc(segments[base + 0]),
      part,
      partCode,
      x: segments[base + 2],
      y: segments[base + 3],
      dir: Math.trunc(segments[base + 4]),
      ang: hasAng ? val5 : undefined,
      alt: part === 'aircraft' && !hasAng && Number.isFinite(val5) ? val5 : undefined,
      fill: segments[base + 6],
      loaded,
      running,
      artic,
    };
  }
  return out;
}
