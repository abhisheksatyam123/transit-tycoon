/**
 * Player bridge types (OpenTTD src/table/bridge_land.h `_orig_bridge`, GPL-2.0 data).
 *
 * Field mapping (OTTD BridgeSpec -> here):
 * - avail_year: TimerGameCalendar::Year{N} -> introYear N (CalendarTime::MIN_YEAR -> 0 = always available).
 * - min_length / max_length: OTTD counts tiles *between* the two heads (heads not counted). Our build span
 *   counts the heads too (MAX_BRIDGE_LENGTH = 12 heads included), so span = length + 2 tiles. UINT16_MAX = no limit.
 * - price: OTTD price multiplier in 1/256ths style units (80 = wooden). costMult = price / 80, applied to the
 *   bridge surcharge per deck tile (config/transport/costs.js bridgeRail / bridgeRoad). Wooden (the untyped default) = 1.0.
 * - speed: OTTD BridgeSpec::speed, "1 unit = 1/1.6 mph = 1 km-ish/h", so the value is km/h. A typed bridge caps a
 *   train or road vehicle on its tiles at this speed (OTTD train_cmd.cpp:437, roadveh likewise).
 * Palette/sprite/pillar fields are not modelled: the deck sprite is shared (renderer/pack/bridges.js).
 *
 * The untyped default bridge (tile.bridgeType absent) is the old single bridge: no speed cap, cost x1.
 */

const UNLIMITED = Infinity;

/** Ordered as in the OTTD table. `id` is what tiles store in tile.bridgeType. */
export const BRIDGE_TYPES = [
  { id: 'wooden', name: 'Wooden', introYear: 0, minLen: 0, maxLen: UNLIMITED, price: 80, speed: 32 },
  // Masonry stone arch (Classical/Medieval/Maritime era; renders as the 'masonry' family in bridgeVector.js).
  { id: 'stone_arch', name: 'Stone Arch', introYear: 0, minLen: 0, maxLen: 8, price: 96, speed: 40 },
  { id: 'concrete', name: 'Concrete', introYear: 0, minLen: 0, maxLen: 2, price: 112, speed: 48 },
  { id: 'girder_steel', name: 'Girder, Steel', introYear: 1930, minLen: 0, maxLen: 5, price: 144, speed: 64 },
  { id: 'suspension_concrete', name: 'Suspension, Concrete', introYear: 0, minLen: 2, maxLen: 10, price: 168, speed: 80 },
  { id: 'suspension_steel', name: 'Suspension, Steel', introYear: 1930, minLen: 3, maxLen: UNLIMITED, price: 185, speed: 96 },
  { id: 'suspension_steel_2', name: 'Suspension, Steel (yellow)', introYear: 1930, minLen: 3, maxLen: UNLIMITED, price: 192, speed: 112 },
  { id: 'cantilever_steel', name: 'Cantilever, Steel', introYear: 1930, minLen: 3, maxLen: 7, price: 224, speed: 160 },
  { id: 'cantilever_steel_2', name: 'Cantilever, Steel (brown)', introYear: 1930, minLen: 3, maxLen: 8, price: 232, speed: 208 },
  { id: 'cantilever_steel_3', name: 'Cantilever, Steel (red)', introYear: 1930, minLen: 3, maxLen: 9, price: 248, speed: 240 },
  { id: 'girder_steel_2', name: 'Girder, Steel (2)', introYear: 1930, minLen: 0, maxLen: 2, price: 240, speed: 256 },
  { id: 'tubular_steel', name: 'Tubular, Steel', introYear: 1995, minLen: 2, maxLen: UNLIMITED, price: 255, speed: 320 },
  { id: 'tubular_steel_2', name: 'Tubular, Steel (2005)', introYear: 2005, minLen: 2, maxLen: UNLIMITED, price: 380, speed: 512 },
  { id: 'tubular_silicon', name: 'Tubular, Silicon', introYear: 2010, minLen: 2, maxLen: UNLIMITED, price: 510, speed: 608 },
];

const BY_ID = new Map(BRIDGE_TYPES.map((t) => [t.id, t]));

/** Type record for an id, or null for unknown ids (the untyped default is handled by callers). */
export function bridgeType(id) { return (id != null && BY_ID.get(id)) || null; }

/** Cost multiplier relative to the untyped bridge (= wooden price). */
export function bridgeCostMult(type) { return type.price / BRIDGE_TYPES[0].price; }

/** Bridge types available in `year` (OTTD avail_year). */
export function bridgeTypesAvailable(year) { return BRIDGE_TYPES.filter((t) => t.introYear === 0 || year >= t.introYear); }

/** Span limits in tiles, heads included: [min, max] (OTTD min/max_length + 2 heads). */
export function bridgeSpanLimits(type) { return [type.minLen + 2, type.maxLen === UNLIMITED ? UNLIMITED : type.maxLen + 2]; }

/** Era index (0 Stone .. 7 AI) implied by a calendar year; mirrors the era boundaries used by the campaign. */
export function eraIndexForYear(year) {
  if (!Number.isFinite(year)) return 6;
  if (year < -2000) return 0;
  if (year < -500) return 1;
  if (year < 500) return 2;
  if (year < 1500) return 3;
  if (year < 1800) return 4;
  if (year < 1950) return 5;
  if (year < 2100) return 6;
  return 7;
}

/**
 * Era-aware preference: Stone/Bronze -> timber; Classical/Medieval/Maritime -> masonry stone arch (when it spans);
 * Industrial -> steel girder; Modern -> suspension/concrete; AI -> tubular. Returns null when no preference applies.
 */
export function eraPreferredBridgeType(eraIndex, len, year = Infinity) {
  const e = Math.max(0, Math.min(7, Math.floor(eraIndex)));
  const fits = (t) => { const [lo, hi] = bridgeSpanLimits(t); return len >= lo && len <= hi; };
  const avail = (id) => { const t = BY_ID.get(id); return t && (t.introYear === 0 || year >= t.introYear) && fits(t) ? t : null; };
  if (e <= 1) return avail('wooden');
  if (e <= 4) return avail('stone_arch') || avail('wooden');
  if (e === 5) return avail('girder_steel') || avail('stone_arch') || avail('wooden');
  if (e === 6) return avail('suspension_steel') || avail('concrete') || avail('girder_steel') || avail('wooden');
  return avail('tubular_steel') || avail('suspension_steel') || avail('wooden');
}

/**
 * 'auto' choice (bridge tool default). Without `eraIndex` it is the fastest type available in `year` whose span limits fit
 * `len` tiles (heads included). With `eraIndex` (or a historical year < 1800 via `opts.eraAware`) the era's signature type wins.
 */
export function autoBridgeType(year, len, eraIndex = undefined) {
  if (Number.isFinite(eraIndex)) {
    const pick = eraPreferredBridgeType(eraIndex, len, Math.max(year, eraIndex >= 5 ? 1930 : -Infinity));
    if (pick) return pick;
  } else if (Number.isFinite(year) && year < 1800) {
    const pick = eraPreferredBridgeType(eraIndexForYear(year), len, year);
    if (pick) return pick;
  }
  let best = null;
  for (const t of bridgeTypesAvailable(year)) {
    const [lo, hi] = bridgeSpanLimits(t);
    if (len >= lo && len <= hi && (!best || t.speed > best.speed)) best = t;
  }
  return best;
}
