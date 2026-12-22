/**
 * Browser-only persistence for the getting-started hint "Don't show again" preference.
 * Extracted from js/ui/windows/system/gettingStarted.js so main.js can check it on boot without
 * pulling the gettingStarted window module into the main bundle.
 */

/** Set to '1' when the player chooses "Don't show again" on the getting-started hint. */
export const HELP_DISMISSED_KEY = 'tt.helpDismissed';

/**
 * Read the persisted "Don't show again" flag; storage errors count as not dismissed.
 * @param {Pick<Storage, 'getItem'> | null | undefined} [storage]
 * @returns {boolean}
 */
export function helpDismissed(storage = globalThis.localStorage) {
  try {
    return storage?.getItem?.(HELP_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Persist or clear "Don't show again" (ignores quota/security errors in restricted browsers).
 * @param {boolean} [dismissed]
 * @param {Pick<Storage, 'setItem' | 'removeItem'> | null | undefined} [storage]
 * @returns {boolean}
 */
export function setHelpDismissed(dismissed = true, storage = globalThis.localStorage) {
  try {
    if (dismissed) {
      storage?.setItem?.(HELP_DISMISSED_KEY, '1');
    } else if (typeof storage?.removeItem === 'function') {
      storage.removeItem(HELP_DISMISSED_KEY);
    } else {
      storage?.setItem?.(HELP_DISMISSED_KEY, '0');
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Persist "Don't show again" (ignores quota/security errors in restricted browsers).
 * @param {Pick<Storage, 'setItem' | 'removeItem'> | null | undefined} [storage]
 * @returns {boolean}
 */
export function dismissHelp(storage = globalThis.localStorage) {
  return setHelpDismissed(true, storage);
}
