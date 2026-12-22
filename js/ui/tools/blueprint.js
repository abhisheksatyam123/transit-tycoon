/**
 * Blueprint tool (OpenLoco Blueprints.cpp): copy mode drags a rectangle and stores the player's track,
 * signals, stops and depots in it (blueprint.js capture); paste mode shows the rotated layout as a ghost
 * (green = ok with cost, red tiles = blocked) and a click pastes it as one undoable action.
 * Keys: R rotates the ghost a quarter turn, C switches back to copy mode. Esc cancels (cancel()).
 * Gated by the feature flag `blueprints` (js/config/features.js): when off, the tool only says so.
 */
import { money } from '../core/format.js';
import { featureOn } from '../../config/features.js';
import { capture, rotateBlueprint, normRect } from '../../simulation/transport/build/blueprint.js';
import { listBlueprints, saveBlueprint, BLUEPRINT_MAX } from '../core/save/blueprintStorage.js';

/** @param {import('../core/app.js').App} app */
export function createBlueprintTool(app) {
  let mode = 'copy'; // 'copy' | 'paste'
  let start = null; // copy drag anchor
  let clip = null; // the blueprint being pasted (unrotated)
  let rot = 0; // quarter turns for the paste ghost
  let lastKey = '';
  let lastTile = null; // last hovered tile, so R/C refresh the ghost without a mouse move
  let copyCount = 0;

  const off = () => { app.toast('Blueprints are switched off (feature flag: blueprints)', 'error', true); };
  const setPreview = (p) => { app.renderer.overlay.preview = p; };

  /** Ghost of the paste at tile t: the exact tiles the dry run changes, red where blocked. */
  const pastePreview = (t) => {
    if (!clip) return;
    lastTile = { x: t.x, y: t.y };
    const key = t.x + ',' + t.y + ',' + rot;
    if (key === lastKey) return;
    lastKey = key;
    const res = app.game.planBlueprint(clip, t.x, t.y, rot);
    const outline = rotateBlueprint(clip, rot).tiles.map((q) => ({ x: t.x + q.dx, y: t.y + q.dy }));
    const bad = res.errors ? res.errors.map((e) => ({ x: e.x, y: e.y })) : [];
    const label = res.ok ? money(res.cost || 0) + ' · paste (' + ['0°', '90°', '180°', '270°'][rot] + ')' : res.error;
    // plan: the exact tiles the paste changes (renderer draws the ghost from it, layers/buildGhost.js);
    // tiles: the outline (cursor-tile fallback and the label anchor). Blocked: empty plan, red badTiles.
    setPreview({ tiles: outline, plan: res.ok ? res.plan : [], ok: !!res.ok, label, badTiles: bad });
  };

  /** Copy drag preview: the rectangle under the drag. */
  const copyPreview = (t) => {
    const r = normRect(start.x, start.y, t.x, t.y);
    const tiles = [];
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) tiles.push({ x, y });
    const key = 'c' + r.x0 + ',' + r.y0 + ',' + r.x1 + ',' + r.y1;
    if (key === lastKey) return;
    lastKey = key;
    setPreview({ tiles, ok: true, label: 'Copy ' + (r.x1 - r.x0 + 1) + '×' + (r.y1 - r.y0 + 1) + ' area' });
  };

  const save = (bp) => {
    copyCount++;
    const name = 'Blueprint ' + copyCount;
    const r = saveBlueprint(name, bp);
    if (!r.ok && typeof localStorage !== 'undefined' && listBlueprints().length >= BLUEPRINT_MAX) {
      app.toast('Blueprint list is full (' + BLUEPRINT_MAX + '); the copy is kept for this session only', 'info', true);
    }
  };

  return {
    id: 'blueprint',
    label: 'Blueprint',
    get hint() {
      if (!featureOn('blueprints')) return 'Blueprints are switched off (feature flag: blueprints)';
      if (mode === 'copy') return 'Drag a rectangle to copy its track, signals, stops and depots. Then click to paste (R rotates, C copies again).';
      return 'Click to paste the blueprint (R rotates 90°, C copies a new area, Esc cancels).';
    },
    key(e) {
      if (!featureOn('blueprints')) return false;
      if (e.key === 'r' || e.key === 'R') {
        if (!clip) return false;
        rot = (rot + 1) % 4;
        lastKey = '';
        if (lastTile) pastePreview(lastTile);
        return true;
      }
      if (e.key === 'c' || e.key === 'C') {
        mode = 'copy'; clip = null; start = null; lastKey = ''; lastTile = null; setPreview(null);
        return true;
      }
      return false;
    },
    move(t) {
      if (!featureOn('blueprints')) return;
      if (mode === 'copy' && start) copyPreview(t);
      else if (mode === 'paste') pastePreview(t);
    },
    down(t) {
      if (!featureOn('blueprints')) return off();
      if (mode === 'copy') { start = { x: t.x, y: t.y }; lastKey = ''; }
    },
    up(t) {
      if (!featureOn('blueprints')) return off();
      if (mode === 'copy') {
        if (!start) return;
        const r = normRect(start.x, start.y, t.x, t.y);
        start = null; lastKey = ''; setPreview(null);
        const res = capture(app.game.state, r);
        if (!res.ok) { app.toast(res.error, 'error', true); return; }
        clip = res.blueprint;
        save(clip);
        mode = 'paste';
        app.toast('Copied ' + res.tiles + ' tiles' + (res.skipped ? ' (' + res.skipped + ' not copyable)' : '') + '. Click to paste; R rotates.', 'good', true);
        return;
      }
      // paste mode: one click = one undoable action
      const res = app.game.pasteBlueprint(clip, t.x, t.y, rot);
      app.exec(res, { x: t.x, y: t.y, sound: 'build', area: res.area });
      lastKey = '';
    },
    cancel() {
      start = null; lastKey = ''; setPreview(null);
      mode = 'copy'; clip = null;
    },
  };
}
