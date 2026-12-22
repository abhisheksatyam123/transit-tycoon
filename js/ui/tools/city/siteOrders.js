/**
 * U3b: pure helpers for ordering player villagers onto construction sites.
 * Contract (U1, agreed): game.listConstructionSites() -> [{siteId:'job:<id>'|'civ:<id>'|'city:<id>',
 * kind, rawId, x, y, w, h, completed, paused, stalled, reason, assignedWorkerIds, presentWorkerIds, requiredWorkers}].
 * Orders: game.civOrder(unitIds, {type:'build', buildingId | jobId | cityBuildingId}).
 * No DOM, no state mutation.
 */

import { campaignActive } from '../../../simulation/industry/campaignIndustries.js';

const PREFIX_KEY = Object.freeze({ civ: 'buildingId', job: 'jobId', city: 'cityBuildingId' });

/** Order payload for a site, or null when the siteId/rawId is not understood. */
export function siteOrderPayload(site) {
  if (!site || typeof site.siteId !== 'string') return null;
  const idx = site.siteId.indexOf(':');
  if (idx <= 0) return null;
  const key = PREFIX_KEY[site.siteId.slice(0, idx)];
  if (!key || site.rawId == null) return null;
  return { type: 'build', [key]: site.rawId };
}

/** True when the site is unfinished, not paused-by-player, and has no workers present. */
export function siteNeedsWorkers(site) {
  if (!site || site.completed) return false;
  const assigned = Array.isArray(site.assignedWorkerIds) ? site.assignedWorkerIds.length : 0;
  if (assigned > 0) return false;
  return Boolean(site.stalled) || /worker/i.test(String(site.reason || site.stallReason || ''));
}

/** Site whose exact tiles (site.tiles, when present) or bounding box contain (tx,ty); unfinished sites only. Last match wins. */
export function siteAtTile(sites, tx, ty) {
  if (!Array.isArray(sites)) return null;
  let hit = null;
  for (const s of sites) {
    if (!s || s.completed || !Number.isFinite(s.x)) continue;
    if (Array.isArray(s.tiles) && s.tiles.length) {
      const onTile = s.tiles.some((t) => (Array.isArray(t) ? t[0] === tx && t[1] === ty : t && t.x === tx && t.y === ty));
      if (onTile) hit = s;
      continue;
    }
    const w = Math.max(1, Math.floor(Number(s.w) || 1));
    const h = Math.max(1, Math.floor(Number(s.h) || 1));
    if (tx >= s.x && tx < s.x + w && ty >= s.y && ty < s.y + h) hit = s;
  }
  return hit;
}

/** Own living villagers the player currently has selected (u.selected, set by rtsSelectTool syncOverlayAndUnits). */
export function selectedBuilderIds(state, playerFactionId = 1) {
  return (Array.isArray(state?.civUnits) ? state.civUnits : [])
    .filter((u) => u && u.selected === true && u.factionId === playerFactionId && u.typeId === 'villager' && u.action !== 'dead')
    .map((u) => u.id);
}

/**
 * builderIds option for a player order. Selected villagers -> {builderIds:[...]}.
 * None selected: campaign -> explicit {builderIds:[]} (sim must not auto-pick); sandbox -> {} (unchanged legacy fallback).
 */
export function workerOrderOpts(state, playerFactionId = 1) {
  const ids = selectedBuilderIds(state, playerFactionId);
  if (ids.length) return { builderIds: ids };
  return campaignActive(state) ? { builderIds: [] } : {};
}

/** Safe read of the sim's site list (optional chaining; empty when the API is absent). */
export function readSites(game) {
  try {
    const list = game?.listConstructionSites?.();
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}
