/**
 * Read-only cargo metadata helpers for the UI (names, colours) from the core data table.
 */
import { CARGOS, CARGO_BY_ID } from '../../config/industry/cargos.js';

/**
 * Name/colour lookup. CARGO_BY_ID also holds the supply-only cargos (BAUX, ALUM, CONC, ELEC, VEHI, CGDS),
 * so a vehicle refitted to one of them shows its name and colour instead of the raw id and the fallback grey.
 * @type {Record<string, {id:string,name:string,color:string,unit:string}>}
 */
const BY_ID = CARGO_BY_ID;

/** All cargo records in table order. */

/**
 * Display name of a cargo id.
 * @param {string} id
 * @returns {string}
 */
export function cargoName(id) {
  return (BY_ID[id] && BY_ID[id].name) || id || '—';
}

/**
 * Colour of a cargo id.
 * @param {string} id
 * @returns {string}
 */
export function cargoColor(id) {
  return (BY_ID[id] && BY_ID[id].color) || '#94a3b8';
}

/**
 * Unit of a cargo id (e.g. 'tonnes').
 * @param {string} id
 * @returns {string}
 */

/**
 * Map of id -> colour (for sprite tinting).
 * @returns {Record<string,string>}
 */
export function cargoColorMap() {
  const m = {};
  // Classic cargos first (unchanged order), then the supply-only ids so the renderer can tint them too.
  for (const c of CARGOS) m[c.id] = c.color;
  for (const id of Object.keys(CARGO_BY_ID)) if (!(id in m)) m[id] = CARGO_BY_ID[id].color;
  return m;
}

/**
 * Small coloured swatch + name element HTML-safe text pieces.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function cargoChip(id) {
  const s = document.createElement('span');
  s.className = 'cargo-chip';
  const dot = document.createElement('i');
  dot.style.background = cargoColor(id);
  s.appendChild(dot);
  s.appendChild(document.createTextNode(cargoName(id)));
  return s;
}
