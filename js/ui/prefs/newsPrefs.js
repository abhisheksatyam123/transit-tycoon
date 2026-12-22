/**
 * Message settings (OpenTTD style) per news category: 'off' | 'summary' | 'full'.
 *  - off: no ticker flash, no sound, no toast (the item is still kept in the news history)
 *  - summary: ticker flash + sound (quiet status-bar ticker, no popup toast)
 *  - full: summary plus a toast
 * Stored in this browser (localStorage 'tt.news'), not in the save and not in the simulation.
 *
 * Routine vehicle first-arrival celebrations ('arrival') default to 'off' so active networks
 * do not flood the player with chimes and ticker flashes; players can re-enable them in
 * Message settings at any time.
 */
import { NEWS_CATEGORY_IDS, newsCategoryOf } from '../../simulation/core/news.js';

export const NEWS_LEVELS = ['off', 'summary', 'full'];
export const NEWS_LEVEL_LABEL = { off: 'Off', summary: 'Summary', full: 'Full' };
const KEY = 'tt.news';

/** Per-category default overrides (categories not listed default to 'summary'). */
export const DEFAULT_NEWS_LEVELS = {
  arrival: 'off',
};

/** Default level for a news category. */
export function defaultNewsLevel(cat) {
  return DEFAULT_NEWS_LEVELS[cat] || 'summary';
}

/** @type {Record<string,string>|null} cache of the saved overrides (null = not read yet) */
let cache = null;

/** @returns {Record<string,string>} saved overrides (only valid entries); cached after the first read */
export function loadNewsPrefs() {
  if (cache) return cache;
  cache = readPrefs();
  return cache;
}

function readPrefs() {
  let raw = null;
  try { raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY); } catch { return {}; }
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    const out = {};
    for (const [k, v] of Object.entries(o || {})) if (NEWS_CATEGORY_IDS.includes(k) && NEWS_LEVELS.includes(v)) out[k] = v;
    return out;
  } catch { return {}; }
}

/** Save the overrides; a category at its default level is stored as absent. */
export function saveNewsPrefs(prefs) {
  const out = {};
  for (const [k, v] of Object.entries(prefs)) {
    if (NEWS_CATEGORY_IDS.includes(k) && NEWS_LEVELS.includes(v) && v !== defaultNewsLevel(k)) out[k] = v;
  }
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* ignore */ }
  cache = out;
}

/** Level of one category given the saved prefs. */
export function newsLevel(prefs, cat) {
  return (prefs && NEWS_LEVELS.includes(prefs[cat])) ? prefs[cat] : defaultNewsLevel(cat);
}

/**
 * What a news event does on screen.
 * @returns {{sound:boolean, flash:boolean, toast:boolean}}
 */
export function newsDisplay(level) {
  if (level === 'off') return { sound: false, flash: false, toast: false };
  if (level === 'full') return { sound: true, flash: true, toast: true };
  return { sound: true, flash: true, toast: false };
}

/**
 * Create a UI-only rate-limiter for incoming news events so bursts (e.g. multiple vehicles
 * arriving or companies acting in the same tick) do not stack chimes, strobe the ticker,
 * or flood the screen with popups. Urgent alerts (accidents / 'bad' kind) bypass cooldowns.
 *
 * @param {{soundCooldownMs?:number, flashCooldownMs?:number, now?:()=>number}} [opts]
 */
export function createNewsRateLimiter(opts = {}) {
  const soundCooldownMs = opts.soundCooldownMs ?? 1500;
  const flashCooldownMs = opts.flashCooldownMs ?? 1000;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  let lastSoundAt = -Infinity;
  let lastFlashAt = -Infinity;

  return {
    /**
     * Filter a raw `newsDisplay` decision for an incoming news item.
     * @param {any} item news item
     * @param {{sound:boolean, flash:boolean, toast:boolean}} display
     * @returns {{sound:boolean, flash:boolean, toast:boolean, groupKey:string|null}}
     */
    decide(item, display) {
      if (!display || (!display.sound && !display.flash && !display.toast)) {
        return { sound: false, flash: false, toast: false, groupKey: null };
      }
      const now = nowFn();
      const cat = newsCategoryOf(item);
      const isUrgent = cat === 'accident' || (item && item.kind === 'bad');

      let sound = false;
      if (display.sound && (isUrgent || now - lastSoundAt >= soundCooldownMs)) {
        sound = true;
        lastSoundAt = now;
      }

      let flash = false;
      if (display.flash && (isUrgent || now - lastFlashAt >= flashCooldownMs)) {
        flash = true;
        lastFlashAt = now;
      }

      return {
        sound,
        flash,
        toast: !!display.toast,
        groupKey: display.toast && !isUrgent ? `news:${cat}` : null,
      };
    },
    reset() {
      lastSoundAt = -Infinity;
      lastFlashAt = -Infinity;
    },
  };
}
