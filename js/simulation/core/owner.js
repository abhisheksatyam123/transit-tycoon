/**
 * Company ownership of vehicles, stations and depots (gap #25 stage 1, AI competitors).
 * The player owns everything that has no `ownerId`; an AI rival's entities carry `ownerId: <rival id>`.
 * Money (income, running costs, purchases) of an entity goes to companyOf(state, entity).
 */

/** Error text for a player command on a rival asset. */
export const RIVAL_OWNED = 'Owned by a rival company';

/** The company record that pays for / earns from an entity (player = state.company). */
export function companyOf(state, entity) {
  const host = (state && state._hostCompany) || state.company;
  if (entity != null) {
    if (entity.ownerId != null) {
      const r = companyById(state, entity.ownerId);
      if (r) return r;
    }
    return host;
  }
  if (state && state.activeCompanyId != null) {
    const r = companyById(state, state.activeCompanyId);
    if (r) return r;
  }
  return host;
}

/** Company record for an owner id (null/undefined = player); null when the rival does not exist. */
export function companyById(state, ownerId) {
  const id = ownerId ?? (state && state.activeCompanyId);
  if (id == null) return (state && state._hostCompany) || state.company;
  return (state.rivals || []).find((r) => r.id === id) || null;
}

/** True when `opts.owner` (null = player) does not own `entity`: a command must refuse it. */
export function ownerMismatch(entity, opts = {}) {
  return ((entity && entity.ownerId) ?? null) !== ((opts && opts.owner) ?? null);
}

/** Give an entity to a rival (ownerId + the rival's list); the player keeps no field. */
export function stampOwner(state, entity, ownerId) {
  if (ownerId == null) return entity;
  const r = companyById(state, ownerId);
  if (!r) return entity;
  entity.ownerId = ownerId;
  return entity;
}

/** Owner id of a map tile: null = player ('company'), rival id = 'rival', undefined = unowned / town. */
export function tileOwnerId(t) {
  if (!t) return undefined;
  if (t.owner === 'rival') return t.rivalId ?? null;
  if (t.owner === 'company') return null;
  return undefined;
}

/** Stamp tile ownership (`'company'` for null/undefined, `'rival'` + `rivalId` for a rival id). */
export function stampTileOwner(t, ownerId) {
  if (!t) return t;
  if (ownerId != null) {
    t.owner = 'rival';
    t.rivalId = ownerId;
  } else {
    t.owner = 'company';
    if ('rivalId' in t) delete t.rivalId;
  }
  return t;
}

/** True when `ownerId` belongs to a human player (Host = null/undefined, or a human rival with `isHuman === true`). */
export function isHumanOwner(state, ownerId) {
  if (ownerId == null) return true;
  const r = companyById(state, ownerId);
  return !!(r && r.isHuman === true);
}
