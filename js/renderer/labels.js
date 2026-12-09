/**
 * Map name signs (OpenTTD style): town names and station names drawn in screen space.
 * Pure helpers (prefs, culling, geometry, styling) live here so they can be unit-tested; the draw
 * and hit-test code is in layers/labels.js. Display-only: never touches the simulation.
 */
import { companyById, companyOf } from '../simulation/owner.js';
import { COMPANY } from './palette.js';

export const LABEL_KEY = 'tt.labels';
/** Station signs are hidden below this zoom (they clutter the map when zoomed far out). */
export const STATION_SIGN_MIN_ZOOM = 0.75;
/** Town population is appended to the town sign from this zoom. */
export const TOWN_POP_MIN_ZOOM = 1;
/** Gap (CSS px) between the anchor point and the bottom of a sign. */
export const SIGN_GAP = 6;

/** Railhead Dispatch v2 enamel world plaque palette tokens. */
export const ENAMEL_PLAQUE = Object.freeze({
  fill: 'rgba(30, 27, 23, 0.93)',
  fillSolid: '#1e1b17',
  townBorder: '#c89b4b',
  stationBorder: '#a38956',
  titleInk: '#f3ead8',
  popWell: 'rgba(14, 12, 10, 0.72)',
  popInk: '#a6967a',
  modePip: Object.freeze({
    rail: '#e09b3d',
    port: '#5fa8a0',
    road: '#d48a3b',
    air: '#6fa3c7',
  }),
});

/** @type {{towns:boolean, stations:boolean, signs:boolean}|null} */
let cache = null;

/** @returns {{towns:boolean, stations:boolean, signs:boolean}} label preferences (all ON by default). */
export function loadLabelPrefs() {
  if (cache) return cache;
  let o = null;
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(LABEL_KEY);
    o = raw ? JSON.parse(raw) : null;
  } catch { o = null; }
  cache = {
    towns: !(o && o.towns === false),
    stations: !(o && o.stations === false),
    signs: !(o && o.signs === false),
  };
  return cache;
}

/** Save one toggle ('towns' | 'stations' | 'signs'). */
export function setLabelPref(key, on) {
  const p = { ...loadLabelPrefs(), [key]: !!on };
  cache = p;
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(LABEL_KEY, JSON.stringify(p)); } catch { /* ignore */ }
  return p;
}

/** Drop the cached prefs (tests). */
export function resetLabelPrefsCache() { cache = null; }

/** Town sign text: "Name" or "Name (pop)" at zoom >= TOWN_POP_MIN_ZOOM. */
export function townSignText(name, population, zoom) {
  if (zoom < TOWN_POP_MIN_ZOOM) return name;
  return `${name} (${Math.round(population || 0)})`;
}

/**
 * Sign box above an anchor point, centred horizontally, bottom edge SIGN_GAP above the anchor.
 * @returns {{x:number,y:number,w:number,h:number}}
 */
export function signRect(ax, ay, w, h) {
  return { x: ax - w / 2, y: ay - SIGN_GAP - h, w, h };
}

/** True when the box intersects the viewport [0,viewW]x[0,viewH] (margin in px). */
export function rectInView(r, viewW, viewH, margin = 0) {
  return r.x + r.w >= -margin && r.x <= viewW + margin && r.y + r.h >= -margin && r.y <= viewH + margin;
}

/**
 * True when two sign boxes overlap, or sit closer than `margin` px.
 * Used to keep higher-priority labels readable (towns > stations > map signs).
 */
export function rectsOverlap(a, b, margin = 0) {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin
    && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}

/** Point-in-box test for click hit testing. */
export function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

/** Whether station signs are drawn at this zoom. */
export function stationSignsVisible(zoom) {
  return zoom >= STATION_SIGN_MIN_ZOOM;
}

/**
 * Station sign colours by owner: player stations use Railhead Dispatch v2 cast-iron charcoal
 * enamel with a brushed-brass hairline; rival stations keep the rival's colour for instant
 * ownership legibility (fallback: a neutral red-orange).
 * @returns {{fill:string, border:string, accent:string, rival:boolean}}
 */
export function stationSignStyle(state, st) {
  const owner = companyOf(state, st);
  const rival = st.ownerId != null && owner !== state.company;
  if (!rival) {
    return {
      fill: ENAMEL_PLAQUE.fill,
      border: ENAMEL_PLAQUE.stationBorder,
      accent: COMPANY.primary,
      rival: false,
    };
  }
  const r = companyById(state, st.ownerId);
  const col = (r && r.colour) || '#d9482b';
  return { fill: col, border: '#fde68a', accent: col, rival: true };
}

/** Format town population for the town banner chip. */
export function formatTownPop(population) {
  return Math.round(population || 0).toLocaleString('en-US');
}

/** Compact single-letter mode badge ('R' | 'B' | 'T' | 'S' | 'A') for a station. */
export function stationModeBadge(st) {
  const k = st && st.kind ? String(st.kind).toLowerCase() : '';
  if (k === 'rail' || k === 'train' || k === 'metro') return 'R';
  if (k === 'bus') return 'B';
  if (k === 'tram' || k === 'truck') return 'T';
  if (k === 'ship' || k === 'dock' || k === 'ferry') return 'S';
  if (k === 'air' || k === 'airport' || k === 'heliport' || k === 'vertiport') return 'A';
  return 'S';
}

/** Compact Railhead Dispatch v2 mode pip colour for a station. */
export function stationModePipColor(st) {
  const k = st && st.kind ? String(st.kind).toLowerCase() : '';
  if (k === 'rail' || k === 'train' || k === 'metro') return ENAMEL_PLAQUE.modePip.rail;
  if (k === 'ship' || k === 'dock' || k === 'ferry') return ENAMEL_PLAQUE.modePip.port;
  if (k === 'bus' || k === 'tram' || k === 'truck' || k === 'road') return ENAMEL_PLAQUE.modePip.road;
  if (k === 'air' || k === 'airport' || k === 'heliport' || k === 'vertiport') return ENAMEL_PLAQUE.modePip.air;
  return ENAMEL_PLAQUE.modePip.port;
}
