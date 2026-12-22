/**
 * Pure helpers for selected-building cues (no canvas, no simulation writes).
 * Tile coordinates are tile centres (see civWorldLayer: centre = x + (w-1)/2),
 * so a w x h footprint spans x-0.5 .. x+w-0.5.
 */

/** Four footprint corners in tile space, ordered N(top), E, S(bottom), W. */
export function getBuildingFootprintCorners(b) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return null;
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 1;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 1;
  const x0 = b.x - 0.5;
  const y0 = b.y - 0.5;
  const x1 = b.x + w - 0.5;
  const y1 = b.y + h - 0.5;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** HP label such as "3600/3600" for completed, living buildings; otherwise null. */
export function formatBuildingHpLabel(b) {
  if (!b || b.completed === false) return null;
  if (!Number.isFinite(b.hp) || !Number.isFinite(b.maxHp) || !(b.maxHp > 0)) return null;
  return `${Math.max(0, Math.ceil(b.hp))}/${Math.ceil(b.maxHp)}`;
}

/** Selection cues only for the player's own buildings (never leak other factions' state). */
export function isOwnSelectableBuilding(b, playerFactionId) {
  return Boolean(b) && (b.factionId === undefined || b.factionId === playerFactionId);
}
