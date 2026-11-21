/**
 * Deterministic regional civic-service seeder for the Moscow scenario.
 * Distributes clinics, hospitals, schools, pocket parks, and civic parks
 * across Moscow's towns/districts so the city starts with a healthy baseline
 * citizen happiness while leaving room for player expansion to Thriving (80%+).
 *
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { placeCityBuilding } from '../cityBuildings.js';

/** Minimum Euclidean tile distance between sampled district service hubs. */
export const MOSCOW_SERVICE_MIN_HUB_SPACING = 18;

/** Maximum number of civic buildings seeded across district hubs. */
export const MOSCOW_SERVICE_MAX_BUILDINGS = 36;

/** Maximum spiral search radius (tiles) around each hub anchor. */
export const MOSCOW_SERVICE_SEARCH_RADIUS = 14;

/** Step size (tiles) for the deterministic spiral placement search. */
export const MOSCOW_SERVICE_SEARCH_STEP = 2;

const PLACE_OPTS = Object.freeze({ free: true, staged: false, skipEnv: true });

function emptyByType() {
  return {
    clinic: 0,
    hospital: 0,
    school: 0,
    pocket_park: 0,
    civic_park: 0,
  };
}

/**
 * Deterministic comparator for ordering towns before hub sampling:
 * populated towns first, then closest to the Kremlin center, with stable
 * tie-breakers on population, coordinates, id, and name.
 */
function compareTownsDeterministic(a, b, kx, ky) {
  const aHasHouses = (Array.isArray(a.houses) && a.houses.length > 0) || (a.population || 0) > 0 ? 1 : 0;
  const bHasHouses = (Array.isArray(b.houses) && b.houses.length > 0) || (b.population || 0) > 0 ? 1 : 0;
  if (aHasHouses !== bHasHouses) return bHasHouses - aHasHouses;

  const da = Math.hypot((a.x || 0) - kx, (a.y || 0) - ky);
  const db = Math.hypot((b.x || 0) - kx, (b.y || 0) - ky);
  if (Math.abs(da - db) > 1e-6) return da - db;

  const pa = a.population || 0;
  const pb = b.population || 0;
  if (pa !== pb) return pb - pa;

  if ((a.x || 0) !== (b.x || 0)) return (a.x || 0) - (b.x || 0);
  if ((a.y || 0) !== (b.y || 0)) return (a.y || 0) - (b.y || 0);

  const aid = a.id != null ? String(a.id) : '';
  const bid = b.id != null ? String(b.id) : '';
  if (aid !== bid) return aid < bid ? -1 : 1;

  const an = String(a.name || '');
  const bn = String(b.name || '');
  return an < bn ? -1 : (an > bn ? 1 : 0);
}

/**
 * Sample district hubs from `towns` in deterministic order, enforcing a minimum
 * spacing of `minSpacing` tiles between any two chosen hubs.
 */
function sampleDistrictHubs(towns, kx, ky, minSpacing) {
  const ordered = towns
    .filter((t) => t && typeof t.x === 'number' && typeof t.y === 'number')
    .slice()
    .sort((a, b) => compareTownsDeterministic(a, b, kx, ky));

  const hubs = [];
  for (let i = 0; i < ordered.length; i++) {
    const t = ordered[i];
    let tooClose = false;
    for (let j = 0; j < hubs.length; j++) {
      if (Math.hypot(t.x - hubs[j].x, t.y - hubs[j].y) < minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) hubs.push(t);
  }
  return hubs;
}

/**
 * Try to place `buildingId` on the nearest valid open road-adjacent tile
 * within a deterministic spiral ring search (`rad <= maxRadius`, `step = 2`).
 * Falls back to a +1 parity-shifted spiral pass if the initial even/odd grid
 * parity misses road-adjacent lots for odd-sized footprints (e.g., 3x3 hospital).
 */
function tryPlaceNear(state, buildingId, ax, ay, maxRadius, step) {
  const spec = CITY_BUILDING_BY_ID[buildingId];
  const map = state && state.map;
  if (!spec || !map) return false;

  const W = map.width;
  const H = map.height;
  const minX = W >= spec.w + 4 ? 2 : 0;
  const maxX = Math.max(minX, W >= spec.w + 4 ? W - spec.w - 2 : W - spec.w);
  const minY = H >= spec.h + 4 ? 2 : 0;
  const maxY = Math.max(minY, H >= spec.h + 4 ? H - spec.h - 2 : H - spec.h);

  const parityOffsets = [
    [0, 0],
    [1, 1],
  ];

  for (let p = 0; p < parityOffsets.length; p++) {
    const baseX = Math.round(ax) + parityOffsets[p][0];
    const baseY = Math.round(ay) + parityOffsets[p][1];

    for (let rad = 0; rad <= maxRadius; rad += step) {
      for (let dy = -rad; dy <= rad; dy += step) {
        for (let dx = -rad; dx <= rad; dx += step) {
          if (rad > 0 && Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
          const cx = Math.max(minX, Math.min(maxX, baseX + dx));
          const cy = Math.max(minY, Math.min(maxY, baseY + dy));
          const res = placeCityBuilding(state, null, buildingId, cx, cy, 0, PLACE_OPTS);
          if (res && res.ok) return true;
        }
      }
    }
  }
  return false;
}

/**
 * Deterministically distribute regional civic services (`clinic`, `hospital`,
 * `school`, `pocket_park`, `civic_park`) across Moscow's towns/districts.
 *
 * @param {object} state game state containing `map` and `towns`
 * @param {{x:number, y:number}|null} [kremlin] Kremlin center anchor (defaults to map center)
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ placed: number, byType: { clinic: number, hospital: number, school: number, pocket_park: number, civic_park: number } }}
 */
export function seedMoscowDistrictServices(state, kremlin, log = []) {
  const byType = emptyByType();
  if (!state || !state.map || !Array.isArray(state.towns) || state.towns.length === 0) {
    return { placed: 0, byType };
  }

  const kx = kremlin && typeof kremlin.x === 'number' ? kremlin.x : Math.floor(state.map.width / 2);
  const ky = kremlin && typeof kremlin.y === 'number' ? kremlin.y : Math.floor(state.map.height / 2);

  const hubs = sampleDistrictHubs(state.towns, kx, ky, MOSCOW_SERVICE_MIN_HUB_SPACING);
  let placed = 0;
  let hubsServed = 0;

  for (let i = 0; i < hubs.length && placed < MOSCOW_SERVICE_MAX_BUILDINGS; i++) {
    const hub = hubs[i];
    const isMajorHub = i % 2 === 0;
    // Balanced 3-pillar bundle per hub: Health + Education + Recreation
    const slots = isMajorHub
      ? [
          ['hospital', 'clinic'],
          ['school'],
          ['civic_park', 'pocket_park'],
        ]
      : [
          ['clinic', 'hospital'],
          ['school'],
          ['pocket_park', 'civic_park'],
        ];

    let placedInHub = 0;
    for (let s = 0; s < slots.length && placed < MOSCOW_SERVICE_MAX_BUILDINGS; s++) {
      const candidates = slots[s];
      for (let c = 0; c < candidates.length; c++) {
        const id = candidates[c];
        if (tryPlaceNear(state, id, hub.x, hub.y, MOSCOW_SERVICE_SEARCH_RADIUS, MOSCOW_SERVICE_SEARCH_STEP)) {
          byType[id]++;
          placed++;
          placedInHub++;
          break;
        }
      }
    }
    if (placedInHub > 0) hubsServed++;
  }

  if (Array.isArray(log)) {
    log.push(
      `district services: seeded ${placed} civic buildings across ${hubsServed}/${hubs.length} hubs ` +
      `(clinic:${byType.clinic}, hospital:${byType.hospital}, school:${byType.school}, ` +
      `pocket_park:${byType.pocket_park}, civic_park:${byType.civic_park})`,
    );
  }

  return { placed, byType };
}
