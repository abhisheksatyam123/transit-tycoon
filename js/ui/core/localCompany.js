/**
 * Local company identity helpers for UI windows.
 * In Single-Player and Co-op multiplayer, `app.localCompanyId` is `null` (so the
 * local player controls `state.company` and entities with `ownerId == null`).
 * In Competitive multiplayer, a guest's `app.localCompanyId` is their rival company id.
 */
import { companyById } from '../../simulation/core/owner.js';

/** @returns {string|number|null} Local company id (`null` for host / single-player / co-op). */
export function localCompanyId(app) {
  return app?.localCompanyId ?? null;
}

/** @returns {object|null} The company record controlled by the local player. */
export function localCompany(app) {
  const state = app?.game?.state;
  if (!state) return null;
  return companyById(state, localCompanyId(app)) || state.company;
}

/** @returns {boolean} True when `entity` is owned by the local player's company. */
export function isLocalOwner(app, entity) {
  return (entity?.ownerId ?? null) === localCompanyId(app);
}
