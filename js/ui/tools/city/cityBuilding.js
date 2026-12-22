/**
 * Smart multi-tile City Building Placement Tool and R/C/I Zone Painting Tool.
 */
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { ZONE_TYPES } from '../../../simulation/city/zoning.js';
import { rectTiles } from '../geometry.js';
import { localCompanyId } from '../../core/localCompany.js';

const ZONE_CYCLE = [...ZONE_TYPES, null];
const ZONE_LABELS = {
  R: 'Residential (R)',
  C: 'Commercial (C)',
  I: 'Industrial / Office (I)',
  null: 'Clear Zone',
};

/** Building-specific placement SFX overrides (defaults to 'build'). */
const BUILDING_PLACE_SOUND = Object.freeze({
  heat_exchanger: 'utility_heat',
  rail_construction_office: 'rail_clack',
});

/** Deposit-gated extractors that auto-enable the geological deposits lens while siting. */
const DEPOSIT_EXTRACTOR_IDS = new Set([
  'iron_mine',
  'bauxite_mine',
  'coal_mine',
  'grain_farm',
  'gravel_quarry',
  'oil_pumpjack',
  'logging_camp',
]);

/**
 * Smart multi-tile building placement tool.
 * Supports footprint rotation (`R`), catalog cycling (`[` / `]`), live suitability preview,
 * and staged construction integration.
 *
 * @param {import('../../core/app.js').App} app
 * @returns {object} Tool
 */
/**
 * Extract coverage/service radius metadata for utility, office, and service buildings
 * so placementPreview can display the exact coverage diamond before clicking.
 * @param {object|null} def Building spec from CITY_BUILDING_BY_ID
 * @returns {{radius:number, color:string, label:string}|null}
 */
export function serviceRadiusForBuilding(def) {
  if (!def || typeof def !== 'object') return null;
  const id = def.id || '';
  if (Number(def.powerServiceRadius) > 0 || id === 'power_substation' || id === 'substation') {
    return { radius: Number(def.powerServiceRadius) || 8, color: '#facc15', label: 'Power coverage' };
  }
  if (Number(def.waterServiceRadius) > 0 || id === 'water_tower') {
    return { radius: Number(def.waterServiceRadius) || 8, color: '#38bdf8', label: 'Water coverage' };
  }
  if (Number(def.distRadius) > 0 || id === 'distribution_office') {
    return { radius: Number(def.distRadius) || 12, color: '#fb923c', label: 'Distribution range' };
  }
  if (id === 'construction_office') {
    return { radius: 24, color: '#f59e0b', label: 'Construction range' };
  }
  if (id === 'heating_plant') {
    return { radius: Number(def.heatingRadius) || 18, color: '#ef4444', label: 'Heating coverage' };
  }
  if (id === 'heat_exchanger') {
    return { radius: Number(def.heatingServiceRadius) || 12, color: '#fb923c', label: 'Heat exchanger coverage' };
  }
  if (id === 'rail_construction_office') {
    return { radius: Number(def.railRange) || 48, color: '#f59e0b', label: 'Rail construction range' };
  }
  if (id === 'repair_workshop') {
    return { radius: Number(def.repairRadius) || 16, color: '#ea580c', label: 'Repair coverage' };
  }
  if (id === 'coal_power_plant' || id === 'solar_plant' || id === 'gas_power_plant') {
    return { radius: 12, color: '#facc15', label: 'Power range' };
  }
  if (id === 'wind_turbine') {
    return { radius: 10, color: '#facc15', label: 'Power range' };
  }
  if (id === 'water_pump' || id === 'sewage_plant') {
    return {
      radius: Number(def.waterLinkRange) || 16,
      color: '#22d3ee',
      label: id === 'sewage_plant' ? 'Sewage link range' : 'Water link range',
    };
  }
  if (id === 'fuel_depot') {
    return { radius: 12, color: '#f59e0b', label: 'Refuel range' };
  }
  if (id === 'fire_station') {
    return { radius: 10, color: '#ef4444', label: 'Fire coverage' };
  }
  if (id === 'police_hq' || id === 'police_station') {
    return { radius: id === 'police_hq' ? 12 : 10, color: '#3b82f6', label: 'Police coverage' };
  }
  if (id === 'hospital' || id === 'clinic') {
    return { radius: id === 'clinic' ? 8 : 10, color: '#f43f5e', label: 'Health coverage' };
  }
  if (id === 'school') {
    return { radius: 10, color: '#a855f7', label: 'Education coverage' };
  }
  if (id === 'university') {
    return { radius: 12, color: '#8b5cf6', label: 'University coverage' };
  }
  if (id === 'recycling_plant') {
    return { radius: 12, color: '#22c55e', label: 'Recycling coverage' };
  }
  if (id === 'post_office') {
    return { radius: 10, color: '#eab308', label: 'Postal coverage' };
  }
  if (id === 'city_hall') {
    return { radius: 14, color: '#f59e0b', label: 'Civic influence' };
  }
  if (Number(def.serviceRadius) > 0) {
    return { radius: Number(def.serviceRadius), color: '#38bdf8', label: 'Service range' };
  }
  return null;
}

export function createCityBuildingTool(app) {
  let buildingId = 'cottage';
  /** @type {0|1} */
  let rot = 0;
  let lastTile = null;
  let levelGround = false; // L toggles: level the footprint to one height first (levelFootprint.js)
  let toolActive = false;
  /** @type {boolean|null} */
  let savedDepositsOverlay = null;

  const getSpec = () => CITY_BUILDING_BY_ID[buildingId] || CITY_BUILDINGS[0] || null;

  const syncDepositsOverlay = () => {
    const overlay = app?.renderer?.overlay;
    if (!overlay) return;
    if (toolActive && DEPOSIT_EXTRACTOR_IDS.has(buildingId)) {
      if (savedDepositsOverlay === null) {
        savedDepositsOverlay = Boolean(overlay.deposits);
      }
      overlay.deposits = true;
    } else if (savedDepositsOverlay !== null) {
      overlay.deposits = savedDepositsOverlay;
      savedDepositsOverlay = null;
    }
  };

  const showPreview = (t) => {
    if (!t) return;
    lastTile = { x: t.x, y: t.y };
    if (!app.renderer?.overlay) return;
    const owner = localCompanyId(app);
    const valOpts = { owner, ...(levelGround ? { levelGround: true } : {}) };
    const res = app.game.validateBuildingPlacement(buildingId, t.x, t.y, rot, valOpts);
    const serviceRadius = serviceRadiusForBuilding(getSpec());
    app.renderer.overlay.buildingPreview = serviceRadius
      ? { ...res, x: t.x, y: t.y, serviceRadius }
      : { ...res, x: t.x, y: t.y };
  };

  const setBuilding = (id) => {
    if (!CITY_BUILDING_BY_ID[id]) return false;
    buildingId = id;
    if (!CITY_BUILDING_BY_ID[id].rotatable) rot = 0;
    syncDepositsOverlay();
    if (lastTile) showPreview(lastTile);
    app.ui?.updateHint?.();
    return true;
  };

  const rotate = () => {
    rot = rot === 0 ? 1 : 0;
    if (lastTile) showPreview(lastTile);
    app.ui?.updateHint?.();
    return rot;
  };

  return {
    id: 'cityBuilding',
    label: 'City Building',
    get hint() {
      const spec = getSpec();
      if (!spec) return 'Click to place a city building.';
      const swap = rot === 1 && !!spec.rotatable;
      const w = swap ? spec.h : spec.w;
      const h = swap ? spec.w : spec.h;
      return `${spec.name} (${w}x${h}) — Click to build. Press R to rotate, [ / ] to cycle buildings.`;
    },
    setBuilding,
    getBuilding: () => buildingId,
    getRotation: () => rot,
    rotate,
    activate() {
      toolActive = true;
      syncDepositsOverlay();
    },
    move: showPreview,
    down(t) {
      if (!t) return;
      const staged = !!getSetting(app.game.state, 'stagedConstruction');
      const res = app.game.placeCityBuilding(buildingId, t.x, t.y, rot, { staged, ...(levelGround ? { levelGround: true } : {}) });
      app.exec(res, { x: t.x, y: t.y, sound: BUILDING_PLACE_SOUND[buildingId] || 'build' });
      if (res && res.ok) {
        const spec = getSpec();
        const w = res.building?.w ?? (rot === 1 && spec?.rotatable ? spec.h : spec?.w ?? 1);
        const h = res.building?.h ?? (rot === 1 && spec?.rotatable ? spec.w : spec?.h ?? 1);
        const suit = res.suitability || 'ideal';
        app.toast?.(`Built ${spec?.name || buildingId} (${w}x${h}, ${suit})`, suit === 'poor' ? 'info' : 'good');
      }
      showPreview(t);
    },
    up() {},
    key(e) {
      if (!e) return false;
      if (e.key === 'l' || e.key === 'L') {
        levelGround = !levelGround;
        app.toast?.('Level ground: ' + (levelGround ? 'on' : 'off'), 'info');
        if (lastTile) showPreview(lastTile);
        return true;
      }
      if (e.key === 'r' || e.key === 'R') {
        rotate();
        const spec = getSpec();
        const swap = rot === 1 && !!spec?.rotatable;
        const w = spec ? (swap ? spec.h : spec.w) : 1;
        const h = spec ? (swap ? spec.w : spec.h) : 1;
        app.toast?.(`Rotation: ${w}x${h}`, 'info');
        return true;
      }
      if (e.key === '[' || e.key === ']') {
        const idx = CITY_BUILDINGS.findIndex((b) => b.id === buildingId);
        const delta = e.key === ']' ? 1 : -1;
        const nextIdx = ((idx < 0 ? 0 : idx) + delta + CITY_BUILDINGS.length) % CITY_BUILDINGS.length;
        const nextSpec = CITY_BUILDINGS[nextIdx];
        if (nextSpec) {
          setBuilding(nextSpec.id);
          app.toast?.(`Building: ${nextSpec.name} (${nextSpec.w}x${nextSpec.h})`, 'info');
        }
        return true;
      }
      return false;
    },
    cancel() {
      toolActive = false;
      syncDepositsOverlay();
      lastTile = null;
      if (app.renderer?.overlay) app.renderer.overlay.buildingPreview = null;
    },
  };
}

/**
 * Click/drag rectangle zoning tool for R / C / I / Clear.
 * Press `C` to cycle `R -> C -> I -> Clear`.
 *
 * @param {import('../../core/app.js').App} app
 * @param {'R'|'C'|'I'|null} [zoneType='R']
 * @returns {object} Tool
 */
export function createZoneTool(app, zoneType = 'R') {
  let currentZone = ZONE_CYCLE.includes(zoneType) ? zoneType : 'R';
  let start = null;

  const zoneLabel = (z) => ZONE_LABELS[String(z)] || 'Zone';

  const updatePreview = (end) => {
    if (!end || !app.renderer?.overlay) return;
    const tiles = start ? rectTiles(start.x, start.y, end.x, end.y) : [{ x: end.x, y: end.y }];
    app.renderer.overlay.preview = {
      tiles,
      ok: true,
      zoneType: currentZone,
      label: `${zoneLabel(currentZone)} · ${tiles.length} tile${tiles.length === 1 ? '' : 's'}`,
    };
  };

  return {
    id: 'zone',
    label: 'Zone Land',
    get hint() {
      return `Zone: ${zoneLabel(currentZone)} (C cycles R -> C -> I -> Clear). Click or drag a rectangle.`;
    },
    getZoneType: () => currentZone,
    setZoneType(z) {
      if (!ZONE_CYCLE.includes(z)) return false;
      currentZone = z;
      app.ui?.updateHint?.();
      return true;
    },
    move(t) {
      updatePreview(t);
    },
    down(t) {
      if (!t) return;
      start = { x: t.x, y: t.y };
      updatePreview(t);
    },
    up(t) {
      if (!start || !t) return;
      const s = start;
      start = null;
      if (app.renderer?.overlay) app.renderer.overlay.preview = null;
      const res = app.game.paintZoneRect(s.x, s.y, t.x, t.y, currentZone);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      if (res && res.ok) {
        const action = currentZone === null ? `Cleared ${res.painted}` : `Zoned ${res.painted} as ${zoneLabel(currentZone)}`;
        app.toast?.(action, 'info');
        if (currentZone !== null && res.noRoad > 0) {
          app.toast?.(`${res.noRoad} zoned tiles have no road access — zones only develop next to roads.`, 'info');
        }
      }
      app.ui?.updateHint?.();
    },
    key(e) {
      if (!e || (e.key !== 'c' && e.key !== 'C')) return false;
      const idx = ZONE_CYCLE.indexOf(currentZone);
      currentZone = ZONE_CYCLE[(idx + 1) % ZONE_CYCLE.length];
      app.ui?.updateHint?.();
      app.toast?.(`Zone mode: ${zoneLabel(currentZone)}`, 'info');
      return true;
    },
    cancel() {
      start = null;
      if (app.renderer?.overlay) app.renderer.overlay.preview = null;
    },
  };
}
