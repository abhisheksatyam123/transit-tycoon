/** Esc closes the topmost thing only: armed order, model viewer, chronicle, then a modal. */

import { closeCivModelViewer, isCivModelViewerOpen } from '../../windows/civ/civModelViewer.js';

export function createEscapeHandler(ctx, { orders, chronicle }) {
  return function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (orders.getArmed()) {
        e.preventDefault();
        e.stopPropagation();
        orders.disarm();
      } else if (isCivModelViewerOpen()) {
        e.preventDefault();
        e.stopPropagation();
        closeCivModelViewer();
      } else if (chronicle.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        chronicle.close();
      } else if (ctx.modals.victory.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.victory.close();
      } else if (ctx.modals.objectives.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.objectives.close();
      } else if (ctx.modals.skirmish.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.skirmish.close();
      } else if (ctx.modals.warStats.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.warStats.close();
      } else if (ctx.modals.diplomacy.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.diplomacy.close();
      } else if (ctx.modals.tech.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.tech.close();
      }
    }
  }
}
