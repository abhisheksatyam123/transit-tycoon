/**
 * Tree-planting options for the Plant trees tool (OpenTTD tree_gui.cpp BuildTreesWindow): the tree type
 * (Random, or one species the renderer draws for the current climate) and the planting mode
 * (Normal = drag area, Forest small / large = scatter a forest group around the clicked tile).
 * H6 brush: size 1..8 ([ ]) for Normal mode (square brush, like the terraform brush) and density
 * (Full 100% / Sparse 40% of plantable tiles, deterministic per tile). Size and density are UI prefs
 * persisted in localStorage 'tt.plant' = {"size":N,"density":"full"|"sparse"} (never the save).
 * The chosen species and mode travel with each planted command.
 */
import { treeSpeciesCount } from '../../../simulation/world/cmdTerraform.js';

export const PLANT_MODE_LABEL = { normal: 'Normal', forestSmall: 'Forest small', forestLarge: 'Forest large' };
export const PLANT_BRUSH_MIN = 1;
export const PLANT_BRUSH_MAX = 8;
export const DENSITY_FRACTION = { full: 1, sparse: 0.4 };
export const DENSITY_LABEL = { full: 'Full', sparse: 'Sparse' };
const KEY = 'tt.plant';

/** @param {unknown} n @returns {number} n clamped to 1..8 (default 1) */
export function clampPlantSize(n) {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) ? Math.max(PLANT_BRUSH_MIN, Math.min(PLANT_BRUSH_MAX, v)) : PLANT_BRUSH_MIN;
}

/** @param {unknown} d @returns {'full'|'sparse'} */
export function clampDensity(d) {
  return d === 'sparse' ? 'sparse' : 'full';
}

/** @param {string|null} raw @returns {{size:number,density:'full'|'sparse'}} */
export function parsePlantPrefs(raw) {
  try {
    const o = JSON.parse(raw || '{}');
    return { size: clampPlantSize(o.size), density: clampDensity(o.density) };
  } catch { return { size: PLANT_BRUSH_MIN, density: 'full' }; }
}

export function loadPlantPrefs() {
  try { return parsePlantPrefs(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)); }
  catch { return { size: PLANT_BRUSH_MIN, density: 'full' }; }
}

/** @param {{size:number,density:string}} p */
export function savePlantPrefs(p) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KEY, JSON.stringify({ size: clampPlantSize(p.size), density: clampDensity(p.density) }));
    }
  } catch { /* not remembered */ }
}

/** Per app: { tree: undefined (random) | species index, mode, size, density }. */
const store = new WeakMap();

/** @param {any} app @returns {{tree: number|undefined, mode: 'normal'|'forestSmall'|'forestLarge', size: number, density: 'full'|'sparse'}} */
export function plantOptions(app) {
  let o = store.get(app);
  if (!o) { o = { tree: undefined, mode: 'normal', ...loadPlantPrefs() }; store.set(app, o); }
  return o;
}

/** @param {any} app @param {{tree?: number|undefined, mode?: string, size?: number, density?: string}} patch */
export function setPlantOptions(app, patch) {
  const o = plantOptions(app);
  if (patch.tree !== undefined || 'tree' in patch) o.tree = patch.tree;
  if (patch.mode) o.mode = patch.mode;
  if (patch.size !== undefined) o.size = clampPlantSize(patch.size);
  if (patch.density !== undefined) o.density = clampDensity(patch.density);
  if (patch.size !== undefined || patch.density !== undefined) savePlantPrefs({ size: o.size, density: o.density });
  return o;
}

/** Species labels for the current climate: "Random" or "Type n of m". */
export function treeTypeLabels(state, tree) {
  if (tree === undefined) return 'random';
  return `type ${tree + 1} of ${treeSpeciesCount(state)}`;
}

/** Ordered species list for the picker: [undefined (random), 0, 1, ...]. */
export function treeTypeChoices(state) {
  const n = treeSpeciesCount(state);
  return [undefined, ...Array.from({ length: n }, (_, i) => i)];
}
