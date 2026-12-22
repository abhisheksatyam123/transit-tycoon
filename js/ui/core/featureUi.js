/**
 * UI visibility for project feature flags (js/config/features.js). Pure helpers: a toolbar item, hotkey
 * action, minimap lens, settings row or company colour row owned by a switched-off feature is not shown.
 * Turning a flag back on restores the item with no other change (the lists in ui/hud/toolbar.js, ui/prefs/hotkeys.js,
 * ui/hud/minimapLenses.js and ui/prefs/settingsGroups.js are never edited for this).
 */
import { featureOn } from '../../config/features.js';

/** UI item id -> feature id. Ids: toolbar tool/window/flyout ids, hotkey action ids, `lens:<id>`, setting keys. */
const ITEM_FEATURE = new Map([
  ['tram', 'trams'],
  ['tramStop', 'trams'],
  ['tramCurveCap', 'trams'],
  ['tramQueue', 'trams'],
  ['metro', 'metro'],
  ['win:metro', 'metro'],
  ['toggle:metroOverlay', 'metro'],
  ['metroOverlay', 'metro'], // hotkey action id (ui/prefs/hotkeys.js HOTKEY_ACTIONS)
  ['lens:metro', 'metro'],
]);

/**
 * @param {string|undefined} id UI item id (undefined = not feature-gated)
 * @returns {boolean} false when the item's feature is switched off
 */
export function featureItemShown(id) {
  const f = id === undefined ? undefined : ITEM_FEATURE.get(id);
  return f === undefined || featureOn(f);
}
