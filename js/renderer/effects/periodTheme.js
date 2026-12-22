/**
 * Render-only "period" theme flag: true for the history10k campaign while the player faction is in a
 * pre-industrial era (eraIndex <= 4, same wood/iron banding as main.js minimap theme). Modern roads
 * (yellow dashes, asphalt) and modern farm art (red steel barn, galvanised silo) are suppressed.
 * Non-campaign games never set it, so modern behaviour is unchanged.
 */
let on = false;
export function periodThemeActive() { return on; }
/** @returns {boolean} true when the value changed (callers invalidate caches once). */
export function setPeriodTheme(v) { v = !!v; if (v === on) return false; on = v; return true; }
/** Derive the flag from game state. */
export function periodThemeFromState(state) {
  if (!state || !state.history10k || state.history10k.enabled !== true) return false;
  const pf = Array.isArray(state.civFactions) ? state.civFactions.find((f) => f && f.isPlayer) : null;
  const raw = Number(pf && pf.eraIndex);
  const idx = Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
  return idx <= 4;
}

/** Player era index while the period theme is on (renders tiles with no explicit roadSurface: <=1 dirt, else cobble). */
let eraIdx = 0;
export function periodEra() { return eraIdx; }
/** @returns {boolean} true when the value changed. */
export function setPeriodEra(n) { n = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0; if (n === eraIdx) return false; eraIdx = n; return true; }
/** Derive the era index from game state (0 when unknown). */
export function periodEraFromState(state) {
  const pf = state && Array.isArray(state.civFactions) ? state.civFactions.find((f) => f && f.isPlayer) : null;
  const raw = Number(pf && pf.eraIndex);
  return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
}
