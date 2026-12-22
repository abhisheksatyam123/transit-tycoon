# Civ + RTS HUD

`js/ui/windows/civ/civRtsHud.js` composes these panels and runs the update order.

## Adding a panel

1. Make `createMyPanel(ctx, deps)` in its own file. Return `{ el, update(...), destroy?() }`.
2. Take shared things from `ctx` (`context.js`): the current game is `ctx.game` (it changes
   on new game, so never keep a copy), tools, `ctx.refresh()`, `ctx.modals`,
   `ctx.invalidateSelection()`. Pass anything only your panel needs through `deps`.
3. In the composer: create it, append `el`, call `update` from `update()` and `destroy`
   from `destroy()`.

A full-screen modal also goes in `MODAL_NAMES` (`modalStack.js`) and `escapeKey.js`.
Redraw only when a signature of the shown data changes.

## Layout

- `data.js`, `format.js`, `viewModels.js`, `simModules.js`: tables and pure readers, no DOM.
- `topBar.js`, `chronicle.js`, `commandBar.js`, `build/`, `selection/`, `modals/`,
  `campaignOrders.js`: panels.
- `icons.js`, `portraits.js`, `commandButton.js`: DOM helpers.
