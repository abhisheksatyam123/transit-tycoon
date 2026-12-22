/** Campaign orders that need a destination tile: arms a map-click catcher. */

import { playCivSfx } from '../../../audio/civSfx.js';

export function createCampaignOrders(ctx) {
  const { renderer, rtsController } = ctx;

  let campaignArmedOrder = null;

  // Campaign selection commands that need a destination tile (Move and
  // Set Gathering Point) arm a map-click catcher: the next click on the
  // world issues exactly the same civOrder / civSetRally call that the
  // RTS right-click handler in rtsSelectTool.js uses for those orders.
  const armCatcher = document.createElement('div');
  armCatcher.className = 'campaign-arm-catcher';
  armCatcher.hidden = true;

  // True only when this HUD armed attack-move through the RTS controller
  // (possible only when the controller itself holds the selection; an
  // externally-harvested campaign selection is armed through the catcher
  // alone, so clearing must never touch the controller in that case).
  let campaignAttackMoveControllerArmed = false;
  function clearControllerAttackMove() {
    if (!campaignAttackMoveControllerArmed) return;
    campaignAttackMoveControllerArmed = false;
    try {
      rtsController?.setAttackMoveArmed?.(false);
    } catch (_) {
      // HUD arming is best-effort; the catcher order below is authoritative.
    }
  }

  function disarmCampaignOrder() {
    const wasArmed = campaignArmedOrder;
    campaignArmedOrder = null;
    armCatcher.hidden = true;
    armCatcher.textContent = '';
    if (wasArmed?.kind === 'attack-move') clearControllerAttackMove();
    if (wasArmed) ctx.invalidateSelection();
  }

  function armCampaignOrder(order) {
    if (!order) return;
    campaignArmedOrder = order;
    armCatcher.hidden = false;
    armCatcher.textContent = order.kind === 'gather-point'
      ? 'Click the map to set the gathering point — right-click or Esc to cancel'
      : order.kind === 'attack-move'
        ? 'Click the map destination to attack-move — Esc to cancel'
        : 'Click the map destination — right-click or Esc to cancel';
    ctx.invalidateSelection();
    playCivSfx('select');
  }

  function campaignTileFromClient(clientX, clientY) {
    const canvasEl = renderer?.canvas;
    const rect = (canvasEl && typeof canvasEl.getBoundingClientRect === 'function')
      ? canvasEl.getBoundingClientRect()
      : armCatcher.getBoundingClientRect();
    if (!rect) return null;
    if (typeof renderer?.pickTile !== 'function') return null;
    const tile = renderer.pickTile(clientX - rect.left, clientY - rect.top);
    if (!tile || !Number.isFinite(tile.x) || !Number.isFinite(tile.y)) return null;
    return { x: tile.x, y: tile.y };
  }

  function issueCampaignCivOrder(unitIds, order) {
    if (!Array.isArray(unitIds) || unitIds.length === 0 || !order) return false;
    if (typeof ctx.game?.civOrder === 'function') {
      ctx.game.civOrder(unitIds.slice(), order);
    } else if (typeof ctx.game?.dispatch === 'function') {
      ctx.game.dispatch('civOrder', { unitIds: unitIds.slice(), ...order });
    } else {
      return false;
    }
    playCivSfx('order');
    ctx.invalidateSelection();
    return true;
  }

  armCatcher.addEventListener('click', (e) => {
    const armed = campaignArmedOrder;
    if (!armed) return;
    disarmCampaignOrder();
    const tile = campaignTileFromClient(e.clientX, e.clientY);
    if (!tile) return;
    if (armed.kind === 'gather-point' && armed.buildingId != null) {
      const bx = Math.round(tile.x);
      const by = Math.round(tile.y);
      if (typeof ctx.game?.civSetRally === 'function') {
        ctx.game.civSetRally(armed.buildingId, bx, by);
        playCivSfx('order');
      } else if (typeof ctx.game?.dispatch === 'function') {
        ctx.game.dispatch('civSetRally', { buildingId: armed.buildingId, x: bx, y: by });
        playCivSfx('order');
      }
      ctx.invalidateSelection();
    } else if (armed.kind === 'gather-point') {
      issueCampaignCivOrder(armed.unitIds, { type: 'gather', x: tile.x, y: tile.y });
    } else if (armed.kind === 'attack-move') {
      issueCampaignCivOrder(armed.unitIds, {
        type: 'attack_move',
        x: tile.x,
        y: tile.y,
        formation: rtsController?.getSelection?.()?.activeFormation || 'line',
      });
    } else {
      issueCampaignCivOrder(armed.unitIds, {
        type: 'move',
        x: tile.x,
        y: tile.y,
        formation: rtsController?.getSelection?.()?.activeFormation || 'line',
      });
    }
    ctx.refresh();
  });
  armCatcher.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const armed = campaignArmedOrder;
    // Attack-move is the controller's right-click order: a right-click on
    // the catcher issues it at that tile instead of merely cancelling.
    if (armed?.kind === 'attack-move') {
      disarmCampaignOrder();
      const tile = campaignTileFromClient(e.clientX, e.clientY);
      if (tile) {
        issueCampaignCivOrder(armed.unitIds, {
          type: 'attack_move',
          x: tile.x,
          y: tile.y,
          formation: rtsController?.getSelection?.()?.activeFormation || 'line',
        });
      }
      ctx.refresh();
      return;
    }
    disarmCampaignOrder();
  });

  return {
    el: armCatcher,
    arm: armCampaignOrder,
    disarm: disarmCampaignOrder,
    issue: issueCampaignCivOrder,
    getArmed: () => campaignArmedOrder,
    setControllerAttackMoveArmed(armed) { campaignAttackMoveControllerArmed = armed; },
  };
}
