/**
 * Baked-sprite humanoids for game units (history: baked sprite pipeline).
 *
 * One registry: assets/sprites/index.json (schema sprite-atlases/1; character entries added by tools/sprites/import-*.mjs). `units[typeId]`
 * (or `units[typeId_<eraId>]` / `units[typeId@<eraId>]` for era-specific units such as villagers) lists body entries
 * (variants, picked by stable unit id) + weapon keys. Each entry folder (`dir`, relative to index.json) holds
 * atlas.png / mask.png / atlas.json and weapons/<weaponKey>/atlas.png + atlas.json. No index, unit not mapped, entry
 * missing / failed / of another era: no sprite is drawn (sprite-only; see js/config/features.js). The retired generic
 * male/female bakes are never loaded (RETIRED_ENTRY_KEYS; tasks/2026-12-19-stone-age-animation T4).
 *
 * Era scoping: an entry with `era` (index field, or one of STONE_AGE_CHARACTERS) is used only when the unit's real
 * era is that era. Stone Age units (STONE_AGE_UNITS) resolve to their own bakes in stone_age even when the index
 * units table lacks them. Stone Age character bakes carry their gear in the mesh: no weapon sprite is ever drawn on them.
 *
 * Draw rules (same as assets/characters/bodies.js):
 *   - feet pivot = atlas cell (32, 53.76) of a 64 px cell; SE / E / NE = flip of SW / W / NW;
 *   - weapon sprite at its own frame offset, above the body when the frame's `front` flag is set, else below;
 *   - team colour: body * (1 - w) + (luminance * 1.8 * team) * w, w = mask / 255.
 *
 * Sprite shape = getUnitSprite (cell 128 x scale 2). Since A2 the canvas is TRIMMED to the alpha bbox (+2 px):
 * `sprite.trim = {x, y}` is its offset inside the full 256 px cell frame; use unitSpriteLayout() in renderer/civ/civUnitSprites.js
 * to place it (pivot and on-screen size unchanged). Canvases are no longer 256x256 per sprite.
 *
 * Memory (A2): decoded bodies live in an LRU bounded by SPRITE_BUDGET_BYTES (24 MB RGBA, counting team tints). Loading is
 * lazy per entry: the first unit that needs an entry starts its fetch; until decoded, callers get no sprite.
 * Nothing here is awaited by the renderer. Debug: window.__spriteAtlasesStats.
 *
 * Imports only the feature flag and the era table: never imports renderer/civ/civUnitSprites.js (no cycle).
 */
import { readPngAtlasMeta } from './pngMeta.js';

import { CIV_ERAS } from '../../config/civ/civRtsEras.js';
import { roleSilhouetteFor } from '../civ/roleSilhouette.js';

/** Era id of the Stone Age (CIV_ERAS[0].id). */
export const STONE_AGE_ERA = 'stone_age';
/**
 * Stone Age game units -> their index entries (variant = stable unit id % length). Used only in the stone_age era.
 * Villager defaults: even id = farmer, odd id = gatherer. Active resource jobs override these in spriteResolve.
 */
export const STONE_AGE_UNITS = Object.freeze({
  villager: Object.freeze(['characters/villager_stone_age_male', 'characters/villager_stone_age_female']),
  clubman: Object.freeze(['characters/clubman']),
  spearman: Object.freeze(['characters/spearman']),
  stone_age_archer: Object.freeze(['characters/stone_age_archer']),
  oldman: Object.freeze(['characters/stone_age_oldman']),
  shaman: Object.freeze(['characters/stone_age_shaman']),
  chieftain: Object.freeze(['characters/stone_age_chief']),
});
/**
 * Stone Age character atlases, including gallery-only characters. Each is scoped to
 * stone_age and has its gear (club, spear, hoe, basket, ...) baked into the body atlas, so weapon sprites are dropped.
 */
export const STONE_AGE_CHARACTERS = Object.freeze([
  'characters/villager_stone_age_male', 'characters/villager_stone_age_female', 'characters/clubman', 'characters/spearman',
  'characters/stone_age_archer', 'characters/stone_age_chief', 'characters/stone_age_scout', 'characters/stone_age_shaman',
  'characters/stone_age_oldman', 'characters/stone_age_stone_thrower', 'characters/stone_age_miner',
]);
const STONE_AGE_CHAR_SET = new Set(STONE_AGE_CHARACTERS);
/** Retired generic bodies (moved out of assets/ on 2026-12-19): never fetched, even when a stale index lists them. */
const RETIRED_ENTRY_KEYS = new Set(['characters/villager_generic_male', 'characters/villager_generic_female']);

/** Registry index folder (contract sprite-atlases/1), relative to the site root. */
export const SPRITE_INDEX_DIR = 'assets/sprites/';
export const SPRITE_INDEX_SCHEMA = 'sprite-atlases/1';
/** Decoded RGBA budget for loaded bodies (atlas + weapons + mask + team tints). Constant. */
export const SPRITE_BUDGET_BYTES = 24 * 1024 * 1024;
/** Per-request network timeout for SPRITE atlas/index fetches (bounded startup gating). */
export const SPRITE_FETCH_TIMEOUT_MS = 12000;
/** Team-tinted atlases kept per body (each counts toward the budget). */
const TINT_CACHE_PER_BODY = 12;
/** Transparent margin kept around the trimmed sprite bbox (texture filtering). */
const TRIM_PAD = 2;

/**
 * Index folder for this page load: SPRITE_INDEX_DIR, or `?spriteroot=<dir>` (debug / tests only, site-root relative,
 * no '..' and only [A-Za-z0-9_./-]).
 */
export function spriteIndexDir() {
  try {
    if (typeof location === 'undefined') return SPRITE_INDEX_DIR;
    const q = new URLSearchParams(location.search).get('spriteroot');
    if (q && /^[A-Za-z0-9_./-]+$/.test(q) && !q.includes('..')) return q.endsWith('/') ? q : q + '/';
  } catch { /* fall through */ }
  return SPRITE_INDEX_DIR;
}

/** Sprite trim on/off. Debug only: ?spritetrim=0 keeps full 256 px cell canvases (used for before/after measurements). */
export function spriteTrimEnabled() {
  try {
    if (typeof location === 'undefined') return true;
    return new URLSearchParams(location.search).get('spritetrim') !== '0';
  } catch { return true; }
}

/** Canvas side in device px (cell 128 x 2). */
export const SPRITE_PX = 256;
/** 1x tier canvas (128 px cell) used when the sprite is not magnified on screen (see spriteScaleFor). */
export const SPRITE_PX_1X = 128;
/** On-screen zoom*dpr above which the 1x atlas would be upscaled (1x canvas px = 0.27 * zoom * dpr device px). */
export const SPRITE_1X_MAX_ZOOM_DPR = 3.7;
/** Screen dir8 (0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW) -> static entry dir name. */
const DIR8_NAME = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
/** Feet pivot in canvas px (vector cell pivot 64,108 x 2). */
export const SPRITE_FEET_X = 128;
export const SPRITE_FEET_Y = 216;
/** Alpha height of the vector villager (idle, S, era 0) in a 256 canvas: artifacts/g1-measure.out.txt (bbox h = 197). */
export const SPRITE_FIG_H_CANVAS = 197;
/** Height variety per unit (stable): multipliers for the variant's height class. */
export const SPRITE_HEIGHT_MULS = Object.freeze([0.95, 1, 1.05]);
/** Game pose -> baked clip. */
const CLIP_FOR_POSE = Object.freeze({
  idle: 'idle', walk: 'walk', haul: 'walk',
  chop: 'attack', mine: 'attack', build: 'attack', forage: 'attack', gather: 'gather', attack: 'attack',
  hit: 'hit',
  death: 'death',
  // Farmer-only work clip (render-only; selected via same-body fallback when an atlas has no attack).
  farm: 'farm',
  // Chieftain-only visual gestures (render-only; selected in civUnitSprites, never sim actions).
  rally: 'rally', command: 'command', ground_slam: 'ground_slam',
  // Shaman-only visual gesture (render-only; heal/support strike in civUnitSprites).
  recover: 'recover',
});
/** Game source dir (screenDir8: 0 N, 1 NE, 2 E, 3 SE, 4 S) -> baked dir + flip. SE/E/NE are flips of SW/W/NW. */
const DIR_FOR_SRC = Object.freeze({
  4: Object.freeze({ dir: 'S', flip: false }),
  0: Object.freeze({ dir: 'N', flip: false }),
  3: Object.freeze({ dir: 'SW', flip: true }),
  2: Object.freeze({ dir: 'W', flip: true }),
  1: Object.freeze({ dir: 'NW', flip: true }),
});
const DEFAULT_TEAM = '#3b82f6';

/** Sprite-cache probe, installed by renderer/civ/civUnitSprites.js (spriteUnits never imports it). Returns {count, bytes}. */
let spriteProbe = () => ({ count: 0, bytes: 0 });
export function setSpriteCacheProbe(fn) { if (typeof fn === 'function') spriteProbe = fn; }

/** Live state. `window.__spriteAtlasesStats` mirrors this object for debugging and probes (getters are live). */
export const spriteStats = {
  ready: false, loading: false, error: null, sprites: 0, fallbacks: 0, notReady: 0, lastError: null, directDraws: 0,
  mode: 'none', indexUrl: null, budgetBytes: SPRITE_BUDGET_BYTES, evictions: 0,
};
Object.defineProperties(spriteStats, {
  entriesLoaded: { enumerable: true, get: () => reg.bodies.size },
  decodedBytes: { enumerable: true, get: () => totalDecodedBytes() },
  cacheSprites: { enumerable: true, get: () => spriteProbe().count },
  cacheBytes: { enumerable: true, get: () => spriteProbe().bytes },
  pendingLoads: { enumerable: true, get: () => [...reg.pending.keys()] },
  loadedKeys: { enumerable: true, get: () => [...reg.bodies.keys()] },
  failedLoads: { enumerable: true, get: () => [...reg.failed.keys()] },
});
if (typeof window !== 'undefined') window.__spriteAtlasesStats = spriteStats;

/** Registry state. bodies: LRU (Map order = recency), pending: in-flight loads, failed: keys never retried. */
const reg = { index: null, indexUrl: null, bodies: new Map(), pending: new Map(), failed: new Map(), pinned: new Set() };
// T3 overlay memo caches (static index data only; invalidated with index/epoch). Keyed by type+era / entry+clips.
const _unitBodiesCache = new Map(); const _usableCache = new Map(); const _weaponKeysCache = new Map(); const _resolveCache = new Map(); const _variantNumCache = new Map();
function _clearResolveCaches(){ _unitBodiesCache.clear(); _usableCache.clear(); _weaponKeysCache.clear(); _resolveCache.clear(); _variantNumCache.clear(); }
let stateEpoch = 0;
/** Monotonic generation bumped on body eviction / retry reset; readiness caches compare against it. */
export function spriteStateEpoch() { return stateEpoch; }
const load = { promise: null, listeners: [] };
const assetListeners = new Set();
export function onSpriteAssetLoaded(fn) { if (typeof fn !== 'function') return () => {}; assetListeners.add(fn); return () => assetListeners.delete(fn); }
function notifySpriteAssetLoaded() { for (const fn of assetListeners) { try { fn(); } catch { /* isolate observers */ } } }

/* ----------------------------------------------------------------------------------------------------------------- */
/* Pure mapping (unit tested)                                                                                          */
/* ----------------------------------------------------------------------------------------------------------------- */

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Baked clip for a canonical game pose (civUnitSprites normalizeUnitPose output), or null when unsupported. */
export function spriteClipForPose(pose) {
  return hasOwn(CLIP_FOR_POSE, pose) ? CLIP_FOR_POSE[pose] : null;
}

/**
 * Nearest available clip inside the SAME body for a canonical game pose (never cross-unit art).
 * Used when an entry has partial clips (e.g. female villager has no death; bodies without 'hit').
 * Returns the direct clip when clips is absent or the clip is present, else a same-body fallback.
 */
const CLIP_FALLBACKS = Object.freeze({
  hit: ['idle', 'attack'],
  death: ['death', 'idle', 'walk'],
  haul: ['walk', 'idle'],
  walk: ['walk', 'idle'],
  // The Stone Age Farmer atlas replaces its old attack sheet with `farm`; only an entry that actually
  // carries a farm clip resolves here, so other units keep their own attack/gather clips unchanged.
  chop: ['attack', 'farm', 'gather', 'idle'],
  mine: ['attack', 'farm', 'gather', 'idle'],
  build: ['attack', 'farm', 'gather', 'idle'],
  forage: ['gather', 'attack', 'farm', 'idle'],
  gather: ['gather', 'attack', 'farm', 'idle'],
  attack: ['attack', 'farm', 'idle'],
  farm: ['farm', 'attack', 'idle'],
  idle: ['idle', 'walk'],
  rally: ['rally', 'idle', 'walk'],
  command: ['command', 'idle', 'walk'],
  ground_slam: ['ground_slam', 'attack', 'idle'],
  recover: ['recover', 'attack', 'idle'],
});
export function spriteClipForPoseIn(pose, clips) {
  const direct = spriteClipForPose(pose);
  if (!clips || typeof clips !== 'object') return direct;
  if (direct && clips[direct]) return direct;
  const list = CLIP_FALLBACKS[pose] || (direct ? [direct] : ['idle']);
  for (const c of list) if (clips[c]) return c;
  const any = Object.keys(clips).find((k) => clips[k]);
  return any || direct;
}

/** Baked dir + flip for a game source dir (0..4), or null for anything else. */
export function spriteDirForSource(srcDir) {
  return typeof srcDir === 'number' && hasOwn(DIR_FOR_SRC, srcDir) ? DIR_FOR_SRC[srcDir] : null;
}

/** Baked frame index for game frame `frame` of `gameFrames` (vector frame count) when the clip has `bakedFrames`. */
export function spriteBakedFrame(frame, gameFrames, bakedFrames) {
  const n = Math.max(1, Math.round(Number(bakedFrames)) || 1);
  const N = Math.max(1, Math.round(Number(gameFrames)) || 1);
  const f = ((Math.round(Number(frame) || 0) % N) + N) % N;
  return Math.min(n - 1, Math.floor((f * n) / N));
}

/**
 * Baked frame for a clip with `bakedFrames` frames, independent of the bake's frame counts:
 *   - looping clips with a cycle `phase` in [0,1) (unitPoseFor .phase): floor(phase * n), so every baked frame
 *     (and its motion peak) is reachable whatever n is (e.g. idle 8, walk 12, attack 16);
 *   - death: endpoint-aligned (first game frame = first baked frame, last = last baked frame, the body on the ground);
 *   - otherwise the game frame mapping spriteBakedFrame.
 */
export function spriteFrameIndex(clip, bakedFrames, frame, gameFrames, phase = null) {
  const n = Math.max(1, Math.round(Number(bakedFrames)) || 1);
  if (clip === 'death') {
    const N = Math.max(1, Math.round(Number(gameFrames)) || 1);
    if (N <= 1 || n <= 1) return 0;
    const f = Math.min(N - 1, Math.max(0, Math.round(Number(frame) || 0)));
    return Math.round((f * (n - 1)) / (N - 1));
  }
  const ph = phase === null || phase === undefined ? NaN : Number(phase);
  if (Number.isFinite(ph)) return Math.min(n - 1, Math.floor((((ph % 1) + 1) % 1) * n));
  return spriteBakedFrame(frame, gameFrames, n);
}

/** Stable integer for a unit id (numbers: |trunc|; strings: 31-hash); null/undefined -> null (default look). */
export function spriteVariantNumber(id) {
  if (typeof id === 'string' && id.length && _variantNumCache.has(id)) return _variantNumCache.get(id);
  if (typeof id === 'number' && Number.isFinite(id)) return Math.abs(Math.trunc(id));
  if (typeof id === 'string' && id.length) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    if (_variantNumCache.size < 8192) _variantNumCache.set(id, h);
    return h;
  }
  return null;
}

/** Era id (CIV_ERAS[i].id) for a raw era index, or null. */
export function spriteEraId(eraIndex) {
  if (eraIndex === null || eraIndex === undefined) return null;
  const n = Number(eraIndex);
  if (!Number.isFinite(n)) return null;
  const e = CIV_ERAS[Math.trunc(n)];
  return e ? e.id : null;
}

/**
 * Index unit for a typeId: tries units[typeId_<eraId>], units[typeId@<eraId>], units[typeId], then units[typeId@*]; the first with a
 * non-empty `bodies` array wins. Returns { key, unit } or null (no index, or not mapped).
 */
export function spriteIndexUnit(typeId, eraIndex = null) {
  const units = reg.index && reg.index.units;
  if (!units || typeof typeId !== 'string' || !typeId) return null;
  const eraId = spriteEraId(eraIndex);
  const cands = spriteIndexEraCandidates(typeId, eraIndex);
  for (const k of cands) {
    const u = hasOwn(units, k) ? units[k] : null;
    if (u && Array.isArray(u.bodies) && u.bodies.length) return { key: k, unit: u };
  }
  return null;
}

/** Era an entry is scoped to: index `era`, else stone_age for the Stone Age character bakes, else null (any era). */
export function spriteEntryEra(entryKey, e = null) {
  if (e && typeof e.era === 'string' && e.era) return e.era;
  return STONE_AGE_CHAR_SET.has(entryKey) ? STONE_AGE_ERA : null;
}

/** Index entry usable for a unit of era `eraId` (null = unknown): drawable kind, not retired, era-scoped entries only in their era. */
function entryUsable(entryKey, eraId) {
  if (typeof entryKey !== 'string') return false;
  const _ck = entryKey + '|' + (eraId ?? '');
  const _hit = _usableCache.get(_ck);
  if (_hit !== undefined) return _hit;
  const _res = _entryUsableInner(entryKey, eraId);
  if (_usableCache.size < 8192) _usableCache.set(_ck, _res);
  return _res;
}
function _entryUsableInner(entryKey, eraId) {
  if (RETIRED_ENTRY_KEYS.has(entryKey)) return false;
  const ents = reg.index && reg.index.entries;
  const e = ents && hasOwn(ents, entryKey) ? ents[entryKey] : null;
  if (!e || (e.kind !== 'anim' && e.kind !== 'static') || typeof e.dir !== 'string') return false;
  const era = spriteEntryEra(entryKey, e);
  return era === null || era === eraId;
}

/** Weapon sprites for a body: none on Stone Age bakes (gear is in the mesh); else unit weapons minus entry.embeddedProps. */
function weaponKeysFor(entryKey, unitWeapons) {
  if (STONE_AGE_CHAR_SET.has(entryKey) || !Array.isArray(unitWeapons)) return [];
  const _wk = unitWeapons.length <= 8 ? entryKey + '|' + unitWeapons.join('\u001f') : null;
  if (_wk) { const _h = _weaponKeysCache.get(_wk); if (_h) return _h; }
  const e = reg.index.entries[entryKey];
  const embedded = e && Array.isArray(e.embeddedProps) ? e.embeddedProps : [];
  const _out = unitWeapons.filter((s, i, a) => typeof s === 'string' && s && !embedded.includes(s) && a.indexOf(s) === i);
  if (_wk && _weaponKeysCache.size < 8192) _weaponKeysCache.set(_wk, _out);
  return _out;
}

/**
 * Usable body list for a typeId in an era: { key, bodies, weapons } or null. Index units first (same candidate order as
 * spriteIndexUnit, bodies filtered by entryUsable); then, in stone_age only, STONE_AGE_UNITS (entries must exist).
 */
export function spriteUnitBodies(typeId, eraIndex = null) {
  if (!reg.index || typeof typeId !== 'string' || !typeId) return null;
  const _bk = typeId + '|' + (eraIndex ?? '');
  if (_unitBodiesCache.has(_bk)) return _unitBodiesCache.get(_bk);
  const eraId = spriteEraId(eraIndex);
  const units = reg.index.units || {};
  for (const k of spriteIndexEraCandidates(typeId, eraIndex)) {
    const u = hasOwn(units, k) ? units[k] : null;
    if (!u || !Array.isArray(u.bodies)) continue;
    const bodies = u.bodies.filter((b) => entryUsable(b, eraId));
    if (bodies.length) { const _r = { key: k, bodies, weapons: Array.isArray(u.weapons) ? u.weapons : [] }; if (_unitBodiesCache.size < 2048) _unitBodiesCache.set(_bk, _r); return _r; }
  }
  if (eraId === STONE_AGE_ERA && hasOwn(STONE_AGE_UNITS, typeId)) {
    const bodies = STONE_AGE_UNITS[typeId].filter((b) => entryUsable(b, eraId));
    if (bodies.length) { const _r = { key: 'stone_age:' + typeId, bodies, weapons: [] }; if (_unitBodiesCache.size < 2048) _unitBodiesCache.set(_bk, _r); return _r; }
  }
  if (_unitBodiesCache.size < 2048) _unitBodiesCache.set(_bk, null);
  return null;
}

/**
 * Resolve the body for a unit: { bodyKey, src: 'index', entryKey, weaponKeys, weapons, mul, static } or null (no sprite). Bodies still loading are resolved too (callers get null sprites and the vector figure until decoded).
 */
function _spriteResolveInner({ kind, typeId = null, variant, eraIndex = null, pose = null, carry = null } = {}) {
  if (!reg.index) return null;
  const type = typeof typeId === 'string' && typeId ? typeId : kind;
  const ub = spriteUnitBodies(type, eraIndex);
  if (!ub) return null;
  const n = spriteVariantNumber(variant);
  let entryKey = ub.bodies[(n === null ? 0 : n) % ub.bodies.length];
  if (type === 'villager' && spriteEraId(eraIndex) === STONE_AGE_ERA) {
    // Keep the job's outfit for hauling, the return walk and the death sequence.
    const resource = pose === 'haul' || pose === 'walk' || pose === 'death' ? carry : null;
    if (pose === 'mine' || resource === 'stone' || resource === 'gold' || resource === 'ore') {
      entryKey = 'characters/stone_age_miner';
    } else if (pose === 'forage' || resource === 'food') {
      entryKey = 'characters/villager_stone_age_female';
    }
    if (!entryUsable(entryKey, STONE_AGE_ERA)) return null;
    // The basket action is not an attack, building or woodcutting animation.
    }
  const e = reg.index.entries[entryKey];
  const clip = e.kind === 'anim' ? spriteClipForPoseIn(pose, e.clips) : 'static';
  if (e.kind === 'anim' && !clip) return null;
  const weaponKeys = weaponKeysFor(entryKey, ub.weapons);
  const bodyKey = 'idx:' + entryKey + (weaponKeys.length ? '+' + weaponKeys.join('+') : '');
  if (reg.failed.has(bodyKey)) return null;
  const mul = n === null ? 1 : SPRITE_HEIGHT_MULS[(n >> 1) % SPRITE_HEIGHT_MULS.length];
  // T4: role silhouette (mapped Stone Age sheets only). Height replaces the id-random
  // variety band for role-mapped units so builds read by role, not by spawn order;
  // width stays near-intrinsic (height * small build adjustment in renderer/civ/roleSilhouette.js).
  const role = roleSilhouetteFor(type, entryKey);
  const roleMul = role.roleKey ? role.height : 1;
  const widthMul = role.roleKey ? role.width : roleMul;
  return { bodyKey, src: 'index', entryKey, clip, weaponKeys, weapons: weaponKeys.length > 0, mul: roleMul, widthMul, roleKey: role.roleKey, varMul: mul, static: e.kind === 'static' };
}

/**
 * Single memoized resolve lookup shared by the public defensive-copy API and internal read-only hot paths.
 * Returns the shared memo entry — callers must treat it as read-only.
 * `typeId` wins when non-empty, else `kind` (same key contract as before).
 * The result depends on the variant only through its body and height class, so the memo is keyed on that class
 * (not on the unit id: thousands of units overflowed the old per-id string cache) and needs no key string.
 */
function resolveLookup(kind, typeId, variant, eraIndex, pose, carry) {
  if (!reg.index) return null;
  const type = typeof typeId === 'string' && typeId ? typeId : (kind ?? '');
  let byEra = _resolveCache.get(type);
  if (byEra === undefined) _resolveCache.set(type, byEra = new Map());
  const era = eraIndex ?? '';
  let node = byEra.get(era);
  if (node === undefined) {
    const ub = spriteUnitBodies(type, eraIndex);
    byEra.set(era, node = { period: (ub ? ub.bodies.length : 1) * SPRITE_HEIGHT_MULS.length * 2, poses: new Map() });
  }
  let byCarry = node.poses.get(pose ?? '');
  if (byCarry === undefined) node.poses.set(pose ?? '', byCarry = new Map());
  let list = byCarry.get(carry ?? '');
  if (list === undefined) byCarry.set(carry ?? '', list = []);
  const n = spriteVariantNumber(variant);
  const slot = n === null ? 0 : 1 + (n % node.period);
  const _c = list[slot];
  if (_c !== undefined) {
    if (_c === null) return null;
    if (reg.failed.has(_c.bodyKey)) return null; // failed bodies are dynamic state, never cached as resolved
    return _c;
  }
  const r = _spriteResolveInner({ kind, typeId, variant, eraIndex, pose, carry });
  if (r === null) { list[slot] = null; return null; }
  if (!reg.failed.has(r.bodyKey)) list[slot] = r;
  return r;
}

export function spriteResolve(args = {}) {
  const { kind, typeId = null, variant, eraIndex = null, pose = null, carry = null } = args || {};
  const r = resolveLookup(kind, typeId, variant, eraIndex, pose, carry);
  if (!r) return null;
  // Defensive copy: callers may mutate their result (weaponKeys push, role fields) without poisoning the memo.
  return { ...r, weaponKeys: r.weaponKeys.slice() };
}

/** Cache / GPU slot key part: 'v' = no baked body for this unit now, else the baked body + weapons + height class. */
export function spriteVariantKey(kind, variant, typeId = null, eraIndex = null, pose = null, carry = null) {
  if (!spriteStats.ready) return 'v';
  const r = spriteResolve({ kind, typeId, variant, eraIndex, pose, carry });
  if (!r) return 'v';
  if (!bodyFor(r)) return 'v';
  return 'g' + r.bodyKey + (r.weapons ? '+w' : '') + '@' + r.mul + 'x' + (r.widthMul ?? r.mul);
}

/**
 * Cache / GPU slot key part for the baked frame ('b<i>') of a loaded body, or null (no baked body / not loaded yet).
 * Two game frames that land on different baked frames must not share a cached sprite (and vice versa).
 */
export function spriteFrameKey({ kind, typeId = null, variant, eraIndex = null, pose, carry = null, frame = 0, gameFrames = 1, phase = null } = {}) {
  if (!spriteStats.ready) return null;
  const r = spriteResolve({ kind, typeId, variant, eraIndex, pose, carry });
  if (!r) return null;
  const body = reg.bodies.get(r.bodyKey);
  if (!body) return null;
  if (r.static) return 'b0';
  const clip = r.clip || spriteClipForPose(pose);
  if (!clip) return null;
  return 'b' + spriteFrameIndex(clip, body.counts[clip] || 1, frame, gameFrames, phase);
}

/* ----------------------------------------------------------------------------------------------------------------- */
/* Loading, LRU and budget                                                                                            */
/* ----------------------------------------------------------------------------------------------------------------- */

/** Register a callback for when the registry becomes ready (called at most once; immediately when already ready). */
export function onSpriteUnitsReady(fn) {
  if (spriteStats.ready) fn();
  else load.listeners.push(fn);
}

/**
 * Start loading (idempotent): ready as soon as index.json is parsed (mode 'index'); bodies load per entry on first use.
 * No / invalid index: ready with mode 'none' (sprites draw nothing; spriteStats.lastError says why).
 * Returns the load promise.
 */
export function preloadSpriteUnits() {
  if (!load.promise) {
    spriteStats.loading = true;
    load.promise = (async () => {
      spriteStats.mode = (await loadIndex()) ? 'index' : 'none';
    })().then(
      () => {
        spriteStats.ready = true;
        spriteStats.loading = false;
        const ls = load.listeners; load.listeners = [];
        for (const fn of ls) { try { fn(); } catch { /* listener errors never break loading */ } }
        notifySpriteAssetLoaded();
      },
      (err) => {
        spriteStats.loading = false;
        spriteStats.error = String((err && err.message) || err);
      },
    );
  }
  return load.promise;
}


/** Content-revision cache key for an index entry: `atlasRevision` (first 16 hex of PNG SHA256,
 *  written by importers) wins; fallback `bytes-<n>` from index bytes, else null (plain URL).
 *  Keyed URLs guarantee frame rects + pixels come from the same atlas version even when a
 *  stale PNG sits in HTTP cache under the unversioned URL (24h max-age). */
export function atlasRevisionFor(entry) {
  if (!entry) return null;
  if (typeof entry.atlasRevision === 'string' && entry.atlasRevision) return entry.atlasRevision;
  const b = Number(entry.bytes);
  return Number.isFinite(b) && b > 0 ? 'bytes-' + Math.round(b) : null;
}
export function atlasCacheMode(url) {
  const v = url && new URL(url).searchParams.get('v');
  return v && /^[0-9a-f]{16}$/.test(v) ? 'default' : 'no-cache';
}
export function versionedAtlasUrl(url, revision) {
  if (!revision) return url;
  const u = new URL(url.href);
  u.searchParams.set('v', revision);
  return u;
}

/** Reads ?spriteroot index. Returns true when a valid sprite-atlases/1 index was loaded; any problem -> false. */
async function loadIndex() {
  try {
    const url = new URL(spriteIndexDir() + 'index.json', document.baseURI);
    const buf = await fetchBuf(url, { cache: 'no-cache' });
    const idx = JSON.parse(new TextDecoder().decode(buf));
    if (!idx || idx.schema !== SPRITE_INDEX_SCHEMA || !idx.units || !idx.entries) {
      spriteStats.lastError = 'index.json: schema is not ' + SPRITE_INDEX_SCHEMA;
      return false;
    }
    reg.index = idx;
    _clearResolveCaches();
    reg.indexUrl = url.href;
    notifySpriteAssetLoaded();
    spriteStats.indexUrl = url.href;
    return true;
  } catch (err) {
    spriteStats.lastError = 'index.json: ' + String((err && err.message) || err);
    return false;
  }
}

/** Bounded fetch: aborts after timeoutMs so a stalled request can never hang startup gating. */
async function fetchBuf(url, { timeoutMs = SPRITE_FETCH_TIMEOUT_MS, cache } = {}) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch { /* ignore */ } }, timeoutMs) : null;
  try {
    const r = await fetch(url, { ...(ctrl ? { signal: ctrl.signal } : {}), ...(cache ? { cache } : {}) });
    if (!r.ok) throw new Error(String(url) + ' HTTP ' + r.status);
    return await r.arrayBuffer();
  } catch (err) {
    const msg = String((err && err.message) || err || '');
    if (ctrl && (err?.name === 'AbortError' || /abort/i.test(msg))) throw new Error(String(url) + ' timeout after ' + timeoutMs + 'ms');
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseJson(buf) { return JSON.parse(new TextDecoder().decode(buf)); }

async function decodeCanvas(buf, type) {
  const bmp = await createImageBitmap(new Blob([buf], { type }));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return c;
}

/** Alpha bbox height (px) of one baked frame. */
function alphaHeight(canvas, f) {
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(f.x, f.y, f.w, f.h).data;
  let y0 = Infinity, y1 = -1;
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      if (d[(y * f.w + x) * 4 + 3] > 10) { if (y < y0) y0 = y; y1 = y; break; }
    }
  }
  return y1 >= 0 ? y1 - y0 + 1 : 0;
}

/** Decode one body: atlas + mask + json and its weapon sheets. parts: [{ atlas: URL, json: URL, props: [name...] }]. */
async function decodeBody(key, { atlasUrl, maskUrl, jsonUrl, parts, optionalMask = false }) {
  // optionalMask (static 8-dir vehicles, A4b): no team-colour mask baked -> the body is drawn untinted
  // Only a content-hash revision (16 hex) is immutable; bytes-* keys must still revalidate (same length != same contents).
  const revCache = (u) => { const m = atlasCacheMode(u); return m === 'default' ? undefined : m; };
  const maskP = optionalMask || !maskUrl ? Promise.resolve(null) : fetchBuf(maskUrl, { cache: revCache(maskUrl) });
  const [atlasBuf, maskBuf, ...partBufs] = await Promise.all([
    fetchBuf(atlasUrl, { cache: revCache(atlasUrl) }), maskP,
    ...parts.flatMap((p) => [fetchBuf(p.atlas, { cache: revCache(p.atlas) }), fetchBuf(p.json, { cache: 'no-cache' })]),
  ]);
  // Prefer embedded metadata inside atlas.png (single self-contained image per unit); fall back to atlas.json.
  let json = await readPngAtlasMeta(atlasBuf);
  if (!json && jsonUrl) {
    json = parseJson(await fetchBuf(jsonUrl, { cache: revCache(jsonUrl) }));
  }
  const atlas = await decodeCanvas(atlasBuf, 'image/png');
  if (json.size && (atlas.width !== json.size.w || atlas.height !== json.size.h)) throw new Error(key + ' atlas size mismatch ' + atlas.width + 'x' + atlas.height + ' vs metadata ' + json.size.w + 'x' + json.size.h);
  let maskR;
  if (maskBuf) {
    const mask = await decodeCanvas(maskBuf, 'image/png');
    if (mask.width !== atlas.width || mask.height !== atlas.height) throw new Error(key + ' mask/atlas size mismatch');
    const md = mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, mask.width, mask.height).data;
    maskR = new Uint8Array(mask.width * mask.height);
    for (let i = 0; i < maskR.length; i++) maskR[i] = md[i * 4];
    mask.width = 0; mask.height = 0;
  } else {
    maskR = null;
  }
  const frames = new Map(), counts = {};
  for (const f of json.frames) {
    frames.set(f.clip + '|' + f.dir + '|' + f.frame, f);
    // dir-only alias: static atlases number their frames by dir index, so static lookups use clip|dir
    if (!frames.has(f.clip + '|' + f.dir)) frames.set(f.clip + '|' + f.dir, f);
    if (f.dir === 'S') counts[f.clip] = (counts[f.clip] || 0) + 1;
  }
  const idle0 = frames.get('idle|S|0') || frames.get('static|S|0') || frames.get('run|S|0') || frames.get('walk|S|0');
  if (!idle0) throw new Error(key + ' has no idle S frame 0');
  const alphaH = alphaHeight(atlas, idle0);
  if (!(alphaH > 0)) throw new Error(key + ' idle S frame 0 is empty');
  // weapon sheets: per-frame items keyed clip|dir|frame, ordered by part.props (unit weapon order)
  const weaponFrames = new Map(), partCanvases = [];
  let order = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const wc = await decodeCanvas(partBufs[2 * i], 'image/png');
    const wj = parseJson(partBufs[2 * i + 1]);
    partCanvases.push(wc);
    order = order.concat(p.props || []);
    for (const f of wj.frames) {
      const k = f.clip + '|' + f.dir + '|' + f.frame;
      if (!weaponFrames.has(k)) weaponFrames.set(k, []);
      weaponFrames.get(k).push({ canvas: wc, f, prop: f.prop || (p.props && p.props[0]) || '' });
    }
  }
  // A5b: optional json.refHeight (atlas px) = the figure's standing height (composites: the rider's). Bodies with it are
  // normalised to that height instead of the whole composite's alpha height, so a mounted unit's rider stays at villager size.
  const refHeight = Number(json.refHeight) > 0 ? Number(json.refHeight) : 0;
  return finishBody(key, { atlas, maskR, frames, counts, alphaH, refHeight, weaponFrames, order, partCanvases });
}

function finishBody(key, b) {
  const refH = b.refHeight > 0 ? b.refHeight : b.alphaH;
  const k = refH > 0 ? SPRITE_FIG_H_CANVAS / refH : 1;
  let base = b.atlas.width * b.atlas.height * 4 + (b.maskR?.length || 0);
  for (const c of b.partCanvases) base += c.width * c.height * 4;
  for (const arr of b.weaponFrames.values()) arr.sort((x, y) => b.order.indexOf(x.prop) - b.order.indexOf(y.prop));
  return {
    key, atlas: b.atlas, maskR: b.maskR, frames: b.frames, counts: b.counts, alphaH: b.alphaH,
    // canvas px per atlas px: the baked figure's alpha height equals the vector villager's in the 256 canvas
    k, refHeight: b.refHeight || 0, weaponFrames: b.weaponFrames, order: b.order, partCanvases: b.partCanvases,
    tints: new Map(), baseBytes: base,
  };
}

/** Bytes held by one body (atlas-side canvases + mask + team tints). */
function bodyBytes(b) {
  let n = b.baseBytes;
  for (const t of b.tints.values()) n += t.width * t.height * 4;
  return n;
}

export function totalDecodedBytes() {
  let n = 0;
  for (const b of reg.bodies.values()) n += bodyBytes(b);
  return n;
}

function releaseBody(b) {
  const rel = (c) => { if (c) { c.width = 0; c.height = 0; } };
  rel(b.atlas);
  for (const c of b.partCanvases) rel(c);
  for (const t of b.tints.values()) rel(t);
  b.tints.clear();
}

/** Evict least-recently-used bodies (never `protect`) until the decoded total is within SPRITE_BUDGET_BYTES. */
function enforceBudget(protect) {
  let total = totalDecodedBytes();
  while (total > SPRITE_BUDGET_BYTES) {
    let victim = null;
    let oldest = Infinity;
    for (const [k, b] of reg.bodies) {
      const used = b.used || 0;
      if (k !== protect && !reg.pinned.has(k) && used < oldest) { victim = k; oldest = used; }
    }
    if (victim === null) break;
    const b = reg.bodies.get(victim);
    total -= bodyBytes(b);
    reg.bodies.delete(victim);
    releaseBody(b);
    stateEpoch++;
    spriteStats.evictions++;
  }
}

let useClock = 0;

/** Loaded body (touches the LRU) or null. */
function getBody(key) {
  const b = reg.bodies.get(key);
  if (b) b.used = ++useClock; // a stamp, not a Map re-insert: this runs once per drawn unit per frame
  return b || null;
}

/** Loaded body for a resolved plan, or start its load (non-blocking) and return null. */
function bodyFor(r) {
  const hit = getBody(r.bodyKey);
  if (hit) return hit;
  startLoad(r.bodyKey, indexBodyLoader(r)).catch(() => {});
  return null;
}

/** Start (or join) a body load; resolves to the body, rejects on failure (failed keys are never retried). */
function startLoad(key, makeLoader) {
  const hit = getBody(key);
  if (hit) return Promise.resolve(hit);
  let p = reg.pending.get(key);
  if (p) return p;
  if (reg.failed.has(key)) return Promise.reject(new Error(reg.failed.get(key)));
  p = Promise.resolve().then(makeLoader).then(
    (body) => {
      reg.pending.delete(key);
      body.used = ++useClock;
      reg.bodies.set(key, body);
      enforceBudget(key);
      notifySpriteAssetLoaded();
      return body;
    },
    (err) => {
      reg.pending.delete(key);
      const msg = String((err && err.message) || err);
      reg.failed.set(key, msg);
      spriteStats.lastError = key + ': ' + msg;
      throw err;
    },
  );
  reg.pending.set(key, p);
  return p;
}

function indexBodyLoader(r) {
  return () => {
    const e = reg.index.entries[r.entryKey];
    const base = new URL(e.dir, reg.indexUrl);
    const rev = atlasRevisionFor(e);
    const parts = r.weaponKeys.map((wk) => ({
      atlas: versionedAtlasUrl(new URL('weapons/' + wk + '/atlas.png', base), rev),
      json: versionedAtlasUrl(new URL('weapons/' + wk + '/atlas.json', base), rev),
      props: [wk],
    }));
    return decodeBody(r.bodyKey, {
      atlasUrl: versionedAtlasUrl(new URL('atlas.png', base), rev), maskUrl: r.static === true || e.hasMask === false ? null : versionedAtlasUrl(new URL('mask.png', base), rev), jsonUrl: versionedAtlasUrl(new URL('atlas.json', base), rev), parts,
      optionalMask: r.static === true,
    });
  };
}

/** True when the decoded body for a resolved plan is currently resident (and not evicted). */
export function spritePlanBodyReady(plan) {
  return !!(plan && reg.bodies.has(plan.bodyKey));
}

/** Pin/unpin resolved body keys so the LRU budget never evicts sprites required by the active roster. */
export function pinSpriteBodyKeys(keys) {
  for (const k of keys || []) if (typeof k === 'string' && k) reg.pinned.add(k);
}

/** Clear failed-body/index state so a crash-free retry (or page reload path) can re-attempt fetches. */
export function resetSpriteForRetry() {
  stateEpoch++; _clearResolveCaches();
  reg.failed.clear();
  reg.pinned.clear();
  spriteStats.lastError = null;
  spriteStats.error = null;
  if (!reg.index || spriteStats.mode !== 'index') {
    reg.index = null;
    reg.indexUrl = null;
    load.promise = null;
    spriteStats.ready = false;
    spriteStats.loading = false;
    spriteStats.mode = 'none';
    spriteStats.indexUrl = null;
  }
}

/**
 * Await one resolved plan's decoded body, with bounded per-attempt timeout and retries.
 * Failed keys are cleared before retry (startLoad normally never retries a key).
 */
export async function preloadSpritePlan(plan, { retries = 1, timeoutMs = SPRITE_FETCH_TIMEOUT_MS } = {}) {
  if (!plan) return null;
  if (reg.bodies.has(plan.bodyKey)) return getBody(plan.bodyKey);
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const body = await withTimeout(startLoad(plan.bodyKey, indexBodyLoader(plan)), timeoutMs, plan.bodyKey);
      pinSpriteBodyKeys([plan.bodyKey]);
      return body;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) reg.failed.delete(plan.bodyKey);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || plan.bodyKey));
}

function withTimeout(promise, ms, label) {
  if (!(ms > 0) || typeof setTimeout !== 'function') return promise;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(String(label || 'load') + ' timeout after ' + ms + 'ms')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

/* ----------------------------------------------------------------------------------------------------------------- */
/* Drawing                                                                                                            */
/* ----------------------------------------------------------------------------------------------------------------- */

function hexRgb(h) {
  const m = /^#([0-9a-f]{6})$/i.exec(h);
  const v = m ? m[1] : DEFAULT_TEAM.slice(1);
  return [0, 2, 4].map((i) => parseInt(v.substr(i, 2), 16) / 255);
}

/** Team-tinted atlas (cached per body and colour, bounded, counted in the budget). Same formula as bodies.js tintSource. */
function tintedAtlas(body, colour) {
  // A maskless PNG has no team-colour pixels. Reuse it rather than caching identical copies per faction.
  if (!body.maskR) return body.atlas;
  const hit = body.tints.get(colour);
  if (hit) { body.tints.delete(colour); body.tints.set(colour, hit); return hit; }
  const W = body.atlas.width, H = body.atlas.height, m = body.maskR;
  const src = body.atlas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  const out = new ImageData(new Uint8ClampedArray(src.data), W, H), o = out.data, s = src.data;
  const [tr, tg, tb] = hexRgb(colour);
  for (let i = 0; i < W * H; i++) {
    const p = i * 4, w = m[i] / 255;
    if (w <= 0 || s[p + 3] === 0) continue;
    const lum = (0.2126 * s[p] + 0.7152 * s[p + 1] + 0.0722 * s[p + 2]) / 255;
    const tR = Math.min(1, lum * 1.8 * tr) * 255, tG = Math.min(1, lum * 1.8 * tg) * 255, tB = Math.min(1, lum * 1.8 * tb) * 255;
    o[p] = s[p] * (1 - w) + tR * w; o[p + 1] = s[p + 1] * (1 - w) + tG * w; o[p + 2] = s[p + 2] * (1 - w) + tB * w;
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').putImageData(out, 0, 0);
  body.tints.set(colour, c);
  while (body.tints.size > TINT_CACHE_PER_BODY) {
    const old = body.tints.keys().next().value;
    const oc = body.tints.get(old);
    body.tints.delete(old);
    if (oc) { oc.width = 0; oc.height = 0; }
  }
  enforceBudget(body.key);
  return c;
}

/**
 * Trim a full cell canvas to its alpha bbox (+TRIM_PAD). Returns { canvas, x, y }: x/y = offset of the new canvas in the
 * original frame. The original canvas is released when a new one is made. No-op when trimming is off or the canvas is empty.
 */
export function trimSpriteCanvas(canvas) {
  const W = canvas.width, H = canvas.height;
  if (!spriteTrimEnabled() || !(W > 0 && H > 0)) return { canvas, x: 0, y: 0 };
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (d[row + x * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return { canvas, x: 0, y: 0 };
  x0 = Math.max(0, x0 - TRIM_PAD); y0 = Math.max(0, y0 - TRIM_PAD);
  x1 = Math.min(W - 1, x1 + TRIM_PAD); y1 = Math.min(H - 1, y1 + TRIM_PAD);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').drawImage(canvas, x0, y0, w, h, 0, 0, w, h);
  canvas.width = 0; canvas.height = 0;
  return { canvas: out, x: x0, y: y0 };
}

/** Feet pair in 64-grid logical units (same shape as vector sprite.feet); fixed, see known gaps. */
const FEET = Object.freeze([Object.freeze({ x: 3.5, y: 0, lift: 0 }), Object.freeze({ x: -3.5, y: 0, lift: 0 })]);

/** Static entry dir name for a screen dir8 (0 N .. 7 NW), as written in static atlas.json `dirs`. */
export function staticDirName(dir8) {
  const d = dir8 !== null && dir8 !== undefined && Number.isFinite(Number(dir8)) ? ((Math.round(Number(dir8)) % 8) + 8) % 8 : 4;
  return DIR8_NAME[d];
}

/**
 * Sprite scale tier for a zoom: 1 (128 px canvas, half the 2x memory) while the atlas is not magnified on screen,
 * else 2 (256 px). On screen a canvas px is 0.27 * zoom * dpr device px, so 1x upscales only above zoom*dpr 3.7.
 * zoom null = unknown (treated as 1). devicePixelRatio > 2 always uses 2.
 */
export function spriteScaleFor(zoom = null) {
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const z = Number.isFinite(Number(zoom)) && Number(zoom) > 0 ? Number(zoom) : 1;
  return dpr > 2 || z * dpr > SPRITE_1X_MAX_ZOOM_DPR ? 2 : 1;
}

/** Index entry for a direct key (e.g. 'animals/deer'), resolved without the units table; null when missing/failed. */
export function spriteResolveEntry(entryKey) {
  if (!reg.index || typeof entryKey !== 'string' || RETIRED_ENTRY_KEYS.has(entryKey)) return null;
  const ents = reg.index.entries;
  const e = ents && hasOwn(ents, entryKey) ? ents[entryKey] : null;
  if (!e || (e.kind !== 'anim' && e.kind !== 'static') || typeof e.dir !== 'string') return null;
  const bodyKey = 'idx:' + entryKey;
  if (reg.failed.has(bodyKey)) return null;
  return { bodyKey, src: 'index', entryKey, weaponKeys: [], weapons: false, mul: 1, static: e.kind === 'static' };
}

/**
 * Draw a loaded index body directly on ctx (no sprite cache), feet at the origin, figure `heightUnits` tall in the
 * current ctx units. clip = requested clip (falls back run -> walk -> idle); phase in [0,1) picks the baked frame.
 * Returns false when the entry is not loaded yet (caller keeps its own art) or the frame is missing.
 */
export function drawSpriteEntryDirect(ctx, entryKey, { clip = 'idle', dir = 'S', flip = false, phase = 0, heightUnits = 16 } = {}) {
  if (!ctx) return false;
  const r = spriteResolveEntry(entryKey);
  if (!r) return false;
  const body = bodyFor(r);
  if (!body) return false;
  const want = [clip, 'run', 'walk', 'idle', 'static'].filter((c, i, a) => a.indexOf(c) === i);
  const c = want.find((k) => body.counts[k]);
  if (!c) return false;
  const n = body.counts[c];
  const fi = Math.min(n - 1, Math.max(0, Math.floor((((Number(phase) || 0) % 1) + 1) % 1 * n)));
  const f = body.frames.get(c + '|' + dir + '|' + fi) || body.frames.get(c + '|' + dir);
  if (!f || !(body.alphaH > 0)) return false;
  const K = (Number(heightUnits) || 16) / body.alphaH;
  ctx.save();
  ctx.scale((flip ? -1 : 1) * K, K);
  ctx.drawImage(body.atlas, f.x, f.y, f.w, f.h, f.offsetX - f.pivot.x, f.offsetY - f.pivot.y, f.w, f.h);
  ctx.restore();
  spriteStats.directDraws++;
  return true;
}

// Match the scratch-cell height used by Canvas, including tall poses above the normal feet row.
function spriteFeetRow(f, scale) {
  return Math.max(108, Math.ceil((f.pivot.y - f.offsetY) * scale) + 8);
}

/** Internal read-only resolve for hot paths: delegates to resolveLookup (one implementation/key/memo as spriteResolve)
 * without the per-call copy/spread allocation. Callers must not mutate the returned object. */
export function resolveRaw(typeId, variant, eraIndex, pose, carry) {
  return resolveLookup(undefined, typeId, variant, eraIndex, pose, carry);
}

/** Shared immutable sheet geometry per decoded body (WeakMap keyed by body: dies with eviction/reset).
 * Geometry depends only on body + clip/dir/frame/flip + role scales; units of the same role/dir/frame share one object. */
const sheetGeomCache = new WeakMap();

/** Maskless character sheets need only one GPU upload. Pose, size and mirroring are instance data.
 * Keep the composite path for masks, separate equipment, static vehicles and unloaded bodies. */
export function spriteUnitSheetFrame(unit, sel, eraIndex, gameFrames) {
  if (!spriteStats.ready) return null;
  const r = resolveRaw(unit.typeId, unit.id, eraIndex, sel.pose, sel.carry);
  if (!r || r.static || r.weapons || !STONE_AGE_CHAR_SET.has(r.entryKey)) return null;
  const body = bodyFor(r);
  if (!body || body.maskR) return null;
  const clip = r.clip || spriteClipForPose(sel.pose), dir = spriteDirForSource(sel.srcDir);
  if (!clip || !dir) return null;
  const fi = spriteFrameIndex(clip, body.counts[clip], sel.frame, gameFrames, sel.phase);
  const flip = dir.flip !== !!sel.mirror;
  const mul = r.mul, widthMul = r.widthMul ?? r.mul;
  const dirName = dir.dir;
  let clips = sheetGeomCache.get(body);
  if (!clips) { clips = new Map(); sheetGeomCache.set(body, clips); }
  let dirs = clips.get(clip);
  if (!dirs) { dirs = new Map(); clips.set(clip, dirs); }
  let frames = dirs.get(dirName);
  if (!frames) { frames = []; dirs.set(dirName, frames); }
  const ix = fi * 2 + (flip ? 1 : 0);
  let list = frames[ix];
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.mul === mul && s.widthMul === widthMul) return s.g;
    }
  }
  const name = clip + '|' + dirName;
  const f = body.frames.get(name + '|' + fi) || body.frames.get(name);
  if (!f) return null;
  const scaleH = body.k * mul / 2;
  const scaleW = body.k * widthMul / 2;
  // Shared descriptor: freeze on insertion so no consumer can poison other units' cached geometry.
  const g = Object.freeze({
    key: 'u:sheet:' + r.bodyKey, source: body.atlas, frame: f, flip,
    width: f.w * scaleW, height: f.h * scaleH, cellH: spriteFeetRow(f, scaleH) + 20,
    px: (f.pivot.x - f.offsetX) / f.w, py: (f.pivot.y - f.offsetY) / f.h,
  });
  if (!list) list = frames[ix] = [];
  if (list.length < 8) list.push({ mul, widthMul, g });
  return g;
}

/**
 * Build one baked sprite (same object shape as getUnitSprite, canvas trimmed + `trim` offset) or null: not ready,
 * unsupported pose / dir, not mapped, body still loading, or any error (counted in spriteStats.fallbacks).
 * The caller falls back to the vector figure on null. `typeId` / `eraIndex` select the index unit (optional; eraIndex
 * is the REAL era index 0..7, see spriteEraId). Static entries (8-dir vehicles) use `dir8` (screen dir8) and no mirror.
 * `scale` 1 = 128 px canvas (feet 64,108), 2 = 256 px canvas (feet 128,216); both keep the same on-screen size.
 * `phase` (cycle position in [0,1), optional) picks the baked frame independently of the game frame count (spriteFrameIndex).
 */
export function buildUnitSprite({ kind, srcDir, pose, carry = null, frame, gameFrames, teamColor, variant, typeId = null, eraIndex = null, dir8 = null, scale = 2, phase = null }) {
  const r = spriteResolve({ kind, typeId, variant, eraIndex, pose, carry });
  if (!r) return null;
  let clip, dirName, flip;
  if (r.static) {
    clip = 'static';
    const d = Number.isFinite(Number(dir8)) ? ((Math.round(Number(dir8)) % 8) + 8) % 8 : 4;
    dirName = DIR8_NAME[d]; flip = false;
  } else {
    clip = r.clip || spriteClipForPose(pose);
    const dir = spriteDirForSource(srcDir);
    if (!clip || !dir) return null;
    dirName = dir.dir; flip = dir.flip;
  }
  if (!spriteStats.ready) { spriteStats.notReady++; spriteStats.fallbacks++; return null; }
  const body = bodyFor(r);
  if (!body) { spriteStats.notReady++; spriteStats.fallbacks++; return null; }
  try {
    const sc = scale === 1 ? 1 : 2;
    const bakedN = r.static ? 1 : (body.counts[clip] || 1);
    const fi = r.static ? 0 : spriteFrameIndex(clip, bakedN, frame, gameFrames, phase);
    const f = body.frames.get(clip + '|' + dirName + '|' + fi) || body.frames.get(clip + '|' + dirName);
    if (!f) throw new Error('no body frame ' + clip + ' ' + dirName + ' ' + fi);
    const colour = typeof teamColor === 'string' && /^#[0-9a-f]{6}$/i.test(teamColor) ? teamColor.toLowerCase() : DEFAULT_TEAM;
    const tinted = tintedAtlas(body, colour);
    const canvas = document.createElement('canvas');
    const KH = body.k * r.mul * (sc / 2);
    const KW = body.k * (r.widthMul ?? r.mul) * (sc / 2);
    const K = KH; // height scale drives feet row / cell height below
    const px = f.pivot.x, py = f.pivot.y;
    // A5b: a figure taller than the 108-row feet line (composites at refHeight scale) gets a taller cell: feet move
    // down so the top of the alpha stays inside the canvas. Cell rows are returned as cellH/pivotY (layout-aware).
    // T4 roles taller than the villager (chief/spearman) grow cellH the same way via KH.
    const feetRow = spriteFeetRow(f, K / sc);
    const cellH = feetRow + 20;
    // Wide swings (notably the miner's rock) can reach beyond the nominal 128px cell.
    // Pad only the scratch canvas; subtract the padding from trim to preserve the scale and pivot.
    const reach = Math.max(px - f.offsetX, f.offsetX + f.w - px) * KW;
    const padX = Math.max(0, Math.ceil(reach) - 64 * sc);
    canvas.width = 128 * sc + 2 * padX;
    canvas.height = cellH * sc;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.imageSmoothingEnabled = true;
    ctx.translate(64 * sc + padX, feetRow * sc);
    ctx.scale((flip ? -1 : 1) * KW, KH);
    const wItems = r.weapons ? (body.weaponFrames.get(clip + '|' + dirName + '|' + fi) || []) : [];
    const weaponPass = (front) => {
      for (const it of wItems) {
        if (!!it.f.front !== front) continue;
        ctx.drawImage(it.canvas, it.f.x, it.f.y, it.f.w, it.f.h, it.f.offsetX - px, it.f.offsetY - py, it.f.w, it.f.h);
      }
    };
    weaponPass(false);
    ctx.drawImage(tinted, f.x, f.y, f.w, f.h, f.offsetX - px, f.offsetY - py, f.w, f.h);
    weaponPass(true);
    const t = trimSpriteCanvas(canvas);
    spriteStats.sprites++;
    return {
      feet: FEET.slice(), canvas: t.canvas, trim: { x: t.x - padX, y: t.y }, cellW: 128, cellH, pivotX: 64, pivotY: feetRow,
      scale: sc, mirrored: false, static: !!r.static, sprite: true, spriteFrame: fi,
    };
  } catch (err) {
    spriteStats.fallbacks++;
    spriteStats.lastError = String((err && err.message) || err);
    return null;
  }
}

/**
 * Test hooks (bun tests in task artifacts folders only; nothing on the page calls these).
 * setIndex installs a parsed sprite-atlases/1 index without fetching; insertBody adds a fake body of `bytes` decoded bytes
 * through the same budget path as a real load.
 */
export const __spriteTest = {
  setIndex(idx, url = 'http://test.invalid/assets/sprites/index.json') {
    stateEpoch++;
    reg.index = idx; _clearResolveCaches(); reg.indexUrl = url; spriteStats.mode = 'index'; spriteStats.indexUrl = url; spriteStats.ready = true;
  },
  reset() {
    stateEpoch++; _clearResolveCaches();
    reg.index = null; reg.indexUrl = null; reg.bodies.clear(); reg.pending.clear(); reg.failed.clear(); reg.pinned.clear();
    spriteStats.ready = false; spriteStats.loading = false; spriteStats.error = null; spriteStats.mode = 'none'; spriteStats.indexUrl = null;
    spriteStats.evictions = 0; spriteStats.fallbacks = 0; spriteStats.notReady = 0; spriteStats.sprites = 0; spriteStats.lastError = null;
  },
  insertBody(key, bytes) {
    const body = {
      key, atlas: { width: 0, height: 0 }, partCanvases: [], tints: new Map(), maskR: null, frames: new Map(), counts: {},
      weaponFrames: new Map(), order: [], baseBytes: bytes,
    };
    reg.bodies.set(key, body);
    enforceBudget(key);
    return [...reg.bodies.keys()];
  },
  touch(key) { return getBody(key) !== null; },
  bodyKeys() { return [...reg.bodies.keys()]; },
  failed(key, msg = 'test') { reg.failed.set(key, msg); },
  notifyLoaded() { notifySpriteAssetLoaded(); },
};

/* ----------------------------------------------------------------------------------------------------------------- */
/* A4a helpers for static entries (js/renderer/core/staticSprites.js). Additive only.                                          */
/* ----------------------------------------------------------------------------------------------------------------- */

/** Index entry by key (e.g. 'buildings/mud_hut') or null. Only meaningful when spriteIndexReady(). */
export function spriteIndexEntry(key) {
  const ents = reg.index && reg.index.entries;
  return ents && typeof key === 'string' && hasOwn(ents, key) ? ents[key] : null;
}

/** True when a sprite-atlases/1 index is loaded (index mode). Does not start any load. */
export function spriteIndexReady() {
  return !!reg.index && spriteStats.mode === 'index';
}

/** Index file URL (href) or null. */
export function spriteIndexHref() {
  return reg.indexUrl;
}

/** Resolve the index unit for a typeId + era with the same candidate order as spriteIndexUnit (exported for statics). */
export function spriteIndexEraCandidates(id, eraIndex = null) {
  const eraId = spriteEraId(eraIndex);
  // Contract order: id_<era>, id@<era>, id, then the wildcard id@* (any era; e.g. 'villager@*').
  const wild = id + '@*';
  return eraId ? [id + '_' + eraId, id + '@' + eraId, id, wild] : [id, wild];
}

/** Loaded LRU body for key (touches recency) or null. */
export function spriteBodyGet(key) {
  return getBody(key);
}

/** Start (or join) a body load through the shared LRU; resolves to the body, rejects on failure. */
export function spriteBodyLoad(key, makeLoader) {
  return startLoad(key, makeLoader);
}

/** Whether a body key has failed before (never retried). */
export function spriteBodyFailed(key) {
  return reg.failed.has(key);
}

export { decodeCanvas as spriteDecodeCanvas, fetchBuf as spriteFetchBuf, parseJson as spriteParseJson, enforceBudget as spriteEnforceBudget };

/** Sync read of a shared-LRU body (touches recency); null when not loaded / evicted. Used by renderer/transport/vehicleSprites.js (A4c). */
export function spriteBodyPeek(key) {
  return getBody(key);
}

/** Index state for static assets (A4c renderer/transport/vehicleSprites.js): enabled flag, parsed sprite-atlases/1 index and its URL (null until loaded). */
export function spriteIndexState() {
  return { enabled: true, index: reg.index, indexUrl: reg.indexUrl };
}
