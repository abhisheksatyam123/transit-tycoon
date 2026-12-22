/**
 * The one object the HUD panels share: the current game, the tools the panels
 * drive, the modal stack and the few values more than one panel reads or writes.
 * `refresh` is the HUD's own update(); the composer assigns it.
 */

import { PLAYER_FACTION_ID } from './data.js';
import { createModalStack } from './modalStack.js';

export function createHudContext({ game, renderer, rtsController, splineBuildTool, onToolClear, onToolbarRefresh }) {
  const ctx = {
    game: game || null,
    renderer,
    rtsController,
    splineBuildTool,
    onToolClear,
    onToolbarRefresh,
    refresh() {},
    modals: createModalStack(),
    minimap: null,
    /** Building definitions startBuild() accepts besides CIV_BUILDINGS (set once the DOM exists). */
    buildingLookup: null,
    /** Signature of the drawn selection panel; clearing it forces a redraw. */
    selectionSignature: '',
    invalidateSelection() { ctx.selectionSignature = ''; },
    /** Shared by the two "idle villager" buttons. */
    idleCycleIndex: 0,
    getPlayerFaction() {
      const factions = ctx.game?.state?.civFactions;
      if (!Array.isArray(factions)) return null;
      return factions.find((f) => f && (f.id === PLAYER_FACTION_ID || f.isPlayer)) || factions[0] || null;
    },
  };
  return ctx;
}
