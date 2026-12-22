/** Pure plan -> readout mapping for the Road/Rail Builder next-piece panel (dry-run of game.planRctPiece). */
import { money } from '../../core/format.js';

export function rctReadout(plan) {
  if (!plan) return { text: '', ok: false, disabled: true, error: null, cost: null, ghostTiles: [] };
  if (plan.ok) {
    return {
      text: 'Cost: ' + money(plan.cost), ok: true, disabled: false, error: null, cost: plan.cost,
      ghostTiles: (plan.tiles || []).map((t) => ({ x: t.x, y: t.y })),
    };
  }
  const error = plan.error || 'Not possible';
  return {
    text: "Can't build: " + error, ok: false, disabled: true, error, cost: null,
    ghostTiles: (plan.badTiles || []).map((t) => ({ x: t.x, y: t.y })),
  };
}
