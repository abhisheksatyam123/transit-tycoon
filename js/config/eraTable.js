/**
 * Canonical 8-era table: the single pure source of truth for era ids, year spans,
 * legacy aliases and year/index mapping. ZERO imports, ZERO DOM.
 */
function mk(index, id, roman, name, startYear, endYear, historyEpoch, aliases) {
  return Object.freeze({
    index, id, roman, name, startYear, endYear, historyEpoch,
    aliases: Object.freeze(aliases),
  });
}

export const CANONICAL_ERAS = Object.freeze([
  mk(0, 'stone_age', 'I', 'Stone Age', -8000, -3000, 'neolithic_wilderness', ['neolithic_wilderness', 'stone']),
  mk(1, 'bronze_age', 'II', 'Bronze Age', -3000, -1200, 'bronze_iron_age', ['bronze']),
  mk(2, 'iron_classical', 'III', 'Iron & Classical Age', -1200, 500, 'bronze_iron_age', ['bronze_iron_age', 'iron_age', 'classical']),
  mk(3, 'medieval_feudal', 'IV', 'Medieval Age', 500, 1500, 'bronze_iron_age', ['medieval_age', 'medieval', 'feudal']),
  mk(4, 'gunpowder_maritime', 'V', 'Gunpowder & Maritime Age', 1500, 1760, 'industrial_revolution', ['renaissance', 'maritime', 'gunpowder', 'age_of_sail']),
  mk(5, 'industrial_steam', 'VI', 'Industrial & Steam Age', 1760, 1920, 'industrial_revolution', ['industrial_age', 'industrial', 'steam', 'industrial_revolution']),
  mk(6, 'modern_information', 'VII', 'Modern & Information Age', 1920, 2030, 'modern_logistics', ['modern_oil_electric', 'silicon_info', 'modern_age', 'modern_logistics', 'silicon_robotics', 'modern', 'information']),
  mk(7, 'ai_singularity', 'VIII', 'AI & Singularity Age', 2030, 9999, 'singularity_epoch', ['singularity_epoch', 'singularity', 'ai']),
]);

export const ERA_START_YEAR = Object.freeze(CANONICAL_ERAS.map((e) => e.startYear));

/** Pre-Era-V 8-era index -> new index (old 4 Industrial -> 5, old 5/6 -> 6, old 7 -> 7). */
export const OLD8_INDEX_TO_NEW = Object.freeze([0, 1, 2, 3, 5, 6, 6, 7]);

const ID_LOOKUP = new Map();
for (const era of CANONICAL_ERAS) ID_LOOKUP.set(era.id, era.id);
for (const era of CANONICAL_ERAS) {
  for (const a of era.aliases) if (!ID_LOOKUP.has(a)) ID_LOOKUP.set(a, era.id);
}

/** Canonical id for a canonical id or legacy alias; null if unknown. */
export function normalizeEraId(id) {
  if (typeof id !== 'string') return null;
  return ID_LOOKUP.get(id.trim().toLowerCase()) ?? null;
}

/** 0..7 for a canonical id / alias, else -1. */
export function eraIndexForId(id) {
  const n = normalizeEraId(id);
  return n ? CANONICAL_ERAS.findIndex((e) => e.id === n) : -1;
}

/** Monotonic calendar year -> era index (0..7). */
export function eraIndexForYear(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return 0;
  for (let i = CANONICAL_ERAS.length - 1; i > 0; i--) {
    if (y >= CANONICAL_ERAS[i].startYear) return i;
  }
  return 0;
}

/** Clamped index -> canonical id. */
export function eraIdForIndex(index) {
  const n = Math.trunc(Number(index));
  const i = Number.isFinite(n) ? Math.max(0, Math.min(CANONICAL_ERAS.length - 1, n)) : 0;
  return CANONICAL_ERAS[i].id;
}
