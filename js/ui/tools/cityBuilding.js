/**
 * Smart multi-tile City Building Placement Tool and R/C/I Zone Painting Tool.
 */
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { getSetting } from '../../simulation/settings.js';
import { ZONE_TYPES } from '../../simulation/zoning.js';
import { rectTiles } from './geometry.js';

const ZONE_CYCLE = [...ZONE_TYPES, null];
const ZONE_LABELS = {
  R: 'Residential (R)',
  C: 'Commercial (C)',
  I: 'Industrial / Office (I)',
  null: 'Clear Zone',
};

/**
 * Smart multi-tile building placement tool.
 * Supports footprint rotation (`R`), catalog cycling (`[` / `]`), live suitability preview,
 * and staged construction integration.
 *
 * @param {import('../app.js').App} app
 * @returns {object} Tool
 */
export function createCityBuildingTool(app) {
  let buildingId = 'cottage';
  /** @type {0|1} */
  let rot = 0;
  let lastTile = null;
  let levelGround = false; // L toggles: level the footprint to one height first (levelFootprint.js)

  const getSpec = () => CITY_BUILDING_BY_ID[buildingId] || CITY_BUILDINGS[0] || null;

  const showPreview = (t) => {
    if (!t) return;
    lastTile = { x: t.x, y: t.y };
    if (!app.renderer?.overlay) return;
    const res = app.game.validateBuildingPlacement(buildingId, t.x, t.y, rot, levelGround ? { levelGround: true } : undefined);
    app.renderer.overlay.buildingPreview = { ...res, x: t.x, y: t.y };
  };

  const setBuilding = (id) => {
    if (!CITY_BUILDING_BY_ID[id]) return false;
    buildingId = id;
    if (!CITY_BUILDING_BY_ID[id].rotatable) rot = 0;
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
    move: showPreview,
    down(t) {
      if (!t) return;
      const staged = !!getSetting(app.game.state, 'stagedConstruction');
      const res = app.game.placeCityBuilding(buildingId, t.x, t.y, rot, { staged, ...(levelGround ? { levelGround: true } : {}) });
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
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
      lastTile = null;
      if (app.renderer?.overlay) app.renderer.overlay.buildingPreview = null;
    },
  };
}

/**
 * Click/drag rectangle zoning tool for R / C / I / Clear.
 * Press `C` to cycle `R -> C -> I -> Clear`.
 *
 * @param {import('../app.js').App} app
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
