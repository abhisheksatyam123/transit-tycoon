/** Cost chips, painted building icons and campaign SVG icons. */

import { getPaintedBuildingSrc } from '../../../renderer/core/paintedSprites.js';
import { hudIcon } from '../hudIcons.js';
import { BUILDING_ICON_ALIASES, RES_ICON_BY_ID, RES_LABEL_BY_ID } from './data.js';
import { capitalize } from './format.js';

/** Render illustrated SVG cost chips (highlighting any resource below stockpile). */
export function appendCostChips(parent, cost, stockpile = null) {
  if (!parent) return;
  const entries = cost && typeof cost === 'object'
    ? Object.entries(cost).filter(([, amt]) => Number.isFinite(Number(amt)) && Number(amt) > 0)
    : [];
  if (entries.length === 0) {
    const freeEl = document.createElement('span');
    freeEl.className = 'civ-cost-chip is-free';
    freeEl.textContent = 'Free';
    parent.appendChild(freeEl);
    return;
  }
  for (let i = 0; i < entries.length; i++) {
    const [resId, rawAmt] = entries[i];
    const req = Math.round(Number(rawAmt));
    const have = stockpile && typeof stockpile === 'object' ? (Number(stockpile[resId]) || 0) : Infinity;
    const isShort = Number.isFinite(have) && have < req;
    const chip = document.createElement('span');
    chip.className = isShort ? 'civ-cost-chip is-short' : 'civ-cost-chip';
    const resName = RES_LABEL_BY_ID[resId] || capitalize(resId);
    chip.title = isShort ? `${resName}: need ${req} (have ${Math.floor(have)})` : `${resName}: ${req}`;
    try {
      const icon = hudIcon(resId);
      icon.classList.add('civ-cost-svg');
      chip.appendChild(icon);
    } catch (_) {
      const fallback = document.createElement('span');
      fallback.textContent = RES_ICON_BY_ID[resId] || resId;
      chip.appendChild(fallback);
    }
    const val = document.createElement('span');
    val.className = 'civ-cost-num';
    val.textContent = String(req);
    chip.appendChild(val);
    parent.appendChild(chip);
  }
}

// Building thumbnails resolve through the shared painted-sprite manifest
// (js/renderer/core/paintedSprites.js getPaintedBuildingSrc) instead of duplicating
// per-era paths here. chariot_stable is a HUD-only alias of chariot_yard art.

export function resolveBuildingPaintedPath(typeId, eraIndex = 0) {
  const id = BUILDING_ICON_ALIASES[typeId] || typeId;
  return getPaintedBuildingSrc(id, eraIndex);
}

export function buildingHudIconKey(bDef, typeId) {
  const id = String(typeId || bDef?.id || '');
  if (id === 'castle') return 'castle';
  if (id === 'market') return 'market';
  if (id === 'dock' || id === 'river_port') return 'dock';
  if (id === 'shipyard') return 'ship';
  if (id.includes('wall')) return 'wall';
  if (id.includes('gate')) return 'gate';
  if (id.includes('tower') || id === 'air_defense_turret' || id === 'missile_silo') return 'tower';
  if (id === 'lumber_camp') return 'wood';
  if (id === 'granary' || id === 'granary_silo' || id === 'watermill' || id === 'irrigation_sluice') return 'food';
  if (id === 'quarry_camp') return 'stone';
  if (id === 'storage_pit' || id === 'storage_depot') return 'depot';
  if (id === 'drone_hangar' || id === 'military_airfield') return 'plane';
  if (bDef?.category === 'housing') return 'housing';
  if (bDef?.category === 'science' || bDef?.isWonder || bDef?.category === 'wonder') return 'science';
  if (bDef?.category === 'military' || bDef?.category === 'defense') return 'military';
  if (bDef?.category === 'economy') return 'industry';
  return 'city';
}

export function appendIllustratedBuildingIcon(parent, typeId, bDef, eraIndex = 0) {
  if (!parent) return;
  const painted = resolveBuildingPaintedPath(typeId, eraIndex);
  if (painted) {
    const img = document.createElement('img');
    img.src = painted;
    img.alt = bDef?.name || String(typeId || '');
    img.className = 'campaign-painted-thumb';
    parent.appendChild(img);
    return;
  }
  try {
    const icon = hudIcon(buildingHudIconKey(bDef, typeId));
    icon.classList.add('campaign-hud-thumb-svg');
    parent.appendChild(icon);
  } catch (_) {
    parent.textContent = (bDef?.name || String(typeId || '?')).charAt(0).toUpperCase();
  }
}

/** Small inline SVG silhouette per campaign build category (stroke = currentColor). */
export function campaignBuildingIconSvg(category) {
  const paths = {
    shelters: '<path d="M3 17 18 6l15 11"/><path d="M7 15v10h22V15"/><path d="M15 25v-6a3 3 0 0 1 6 0v6"/>',
    workshops: '<path d="M5 26V12l9-6 9 6v14"/><path d="M23 26V7h6v19"/><path d="M9 26v-6h6v6"/>',
    forage: '<path d="M18 3l6 9h-3l4 6H11l4-6h-3z"/><path d="M18 18v7M12 25h12"/><circle cx="7.5" cy="22.5" r="2.6"/><circle cx="28.5" cy="22.5" r="2.6"/>',
    defense: '<path d="M10 27V9h3.5v3h4V9H21v3h5v15"/><path d="M18 9V4M18 4h6l-2 2.5L24 9h-6"/><path d="M15 27v-6a3 3 0 0 1 6 0v6"/>',
    ceremony: '<path d="M4 10 18 4l14 6"/><path d="M6 13.5h24M8 13.5V23M15 13.5V23M21 13.5V23M28 13.5V23M5 26.5h26M5 23h26"/>',
  };
  return `<svg viewBox="0 0 36 30" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[category] || paths.workshops}</svg>`;
}

/** Small inline SVG icons for the campaign selection command buttons. */
export function campaignCommandIconSvg(kind) {
  const paths = {
    move: '<path d="M4 20 19 5"/><path d="M11 5h8v8"/><circle cx="4" cy="20" r="1.6"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    attack: '<path d="M4 4l10 10M20 4L10 14"/><path d="M13.5 4.5l5-1 1 5M4.5 13.5l-1 5 5 1"/><circle cx="9" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/>',
    hunt: '<path d="M7 5 5 2M10 5l0-3M13 5l2-3"/><path d="M10 9c-3 2-5 5-5 8l6 3 6-3c0-3-2-6-5-8z"/><path d="M6 22l1-5M14 22l1-5"/><path d="M10 9v-4"/>',
    gather: '<path d="M5 11h14l-2 9H7z"/><path d="M8 11c0-3 2-5 4-5s4 2 4 5"/><circle cx="12" cy="6.5" r="1.4"/><path d="M9 16h6"/>',
    construct: '<path d="M14 3l7 7-4 1-4-4z"/><path d="M12.5 9.5 5 17l-2 5 5-2 7.5-7.5"/>',
    'build-economic': '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    'build-military': '<path d="M12 3l7 2.8V11c0 4.8-3 7.9-7 10-4-2.1-7-5.2-7-10V5.8z"/><path d="M12 7v6M9.5 10h5"/>',
    repair: '<path d="M13.5 4.5 16 2l1.5 4.5L21 8l-2.5 2.5L20 14l-4.5-1.5L13 15l-1.5-4.5L8 9l2.5-2.5L9.5 3l4 1.5z"/><path d="M12 12v6M9 15h6"/>',
    deposit: '<path d="M4 5h16l-1.8 6H5.8z"/><path d="M12 11v5M9.2 13.4 12 16.2l2.8-2.8"/><path d="M4 20h16"/>',
    retreat: '<path d="M4 12 12 5l8 7"/><path d="M7 10v10h10V10"/><path d="M12 20v-5"/>',
    unload: '<path d="M4 13h16l-2 7H6z"/><path d="M12 3v8M8.5 7.5 12 11l3.5-3.5"/>',
    'gather-point': '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    cancel: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[kind] || ''}</svg>`;
}
