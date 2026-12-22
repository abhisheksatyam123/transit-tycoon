import { saveHeld } from '../simulation/core/save/saveHold.js';
/**
 * Input: mouse / keyboard / touch on the world canvas -> camera movement and active tool.
 * Left button = tool (or inspect when no tool), right/middle drag = pan, wheel = zoom,
 * WASD / arrows = pan, + / - = zoom, Esc = cancel tool / close top window.
 */
import { play } from '../audio/sfx.js';
import { netActive, setNetActive } from '../renderer/net/state.js';
import { labelAt } from '../renderer/overlays/labelLayer.js';
import { openSignPrompt } from '../ui/tools/sign.js';
import { findSign } from '../simulation/world/cmdSign.js';
import { TRANSPARENCY_OPTIONS, TRANSPARENCY_HIDDEN, loadTransparency, setTransparency, setTransparencyValue } from '../renderer/core/transparency.js';
import { getSetting } from '../simulation/core/settings.js';
import { runFixedShortcut } from './fixedShortcuts.js';
import { keyFromEvent, isEditableTarget } from '../ui/prefs/hotkeys.js';
import { dismissTopToast } from '../ui/hud/toast.js';
import { petWildlifeAt, petWildlifeAnimal, isPettableAnimal } from './wildlifePet.js';


const PAN_SPEED = 700; // CSS px per second

/**
 * Wire input handlers.
 * @param {import('../ui/core/app.js').App} app
 * @param {HTMLCanvasElement} canvas
 * @param {Record<string,()=>void>} shortcuts key -> action (lower-case keys)
 * @returns {{update:(dt:number)=>void}} per-frame updater for held keys
 */
export function setupInput(app, canvas, shortcuts) {
  // SV: while a sliced save reads the state, pointer/keyboard commands are blocked (capture phase on window).
  const blockWhileSaving = (e) => { if (saveHeld()) { e.stopPropagation(); e.preventDefault(); } };
  for (const t of ['pointerdown', 'click', 'dblclick', 'keydown']) { // wheel (camera zoom) never mutates state: left passive
    window.addEventListener(t, blockWhileSaving, { capture: true, passive: false });
  }
  const held = new Set();
  let panning = false, rightPan = false, panX = 0, panY = 0, panMoved = 0;
  let leftDown = false;
  let rtsDrag = false;
  // Set at press when a tool owned the drag; if the tool is cancelled mid-drag (Esc, right-click, setGame),
  // the matching release must not fall through to the no-tool click (inspect/open window).
  let downWithTool = false;
  let lastTile = { x: -1, y: -1 };
  let lastCtrl = false;
  let lastPingAt = 0;
  /** @type {Map<number,{x:number,y:number}>} active touches for pinch zoom */
  const touches = new Map();
  let pinchDist = 0;
  // W14c: a touch that moves more than TAP_PX (summed) is a pan, never a tap; a multi-finger gesture never ends in a tap.
  const TAP_PX = 8;
  const ZOOM_MIN = 0.5, ZOOM_MAX = 2.6;
  let gestureMulti = false;
  /** One-finger box-select drag state while the HUD Select toggle is on: { id, x, y, started }. */
  let selTouch = null;
  /** Anchored, clamped zoom: factor > 1 zooms in. The anchor point (px,py) stays fixed under the finger / cursor. */
  const zoomBy = (factor, px, py) => {
    const cam = app.renderer.camera;
    if (!Number.isFinite(factor) || factor <= 0) return;
    const cur = cam.zoom;
    if (factor > 1 && cur >= ZOOM_MAX) return;
    const target = Math.max(ZOOM_MIN, Math.min(Math.max(ZOOM_MAX, factor < 1 ? cur : 0), cur * factor));
    if (px === undefined) cam.zoomAt(target / cur);
    else cam.zoomAt(target / cur, px, py);
  };
  app.zoomBy = zoomBy;

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const inMap = (t) => app.game.inBounds(t.x, t.y);
  const pickSplineWorld = (p) => {
    const t = app.renderer.pickTile(p.x, p.y);
    if (!t || !inMap(t)) return null;
    return { x: t.x + 0.5, y: t.y + 0.5 };
  };

  // Visual-only pet tap on a living predator cat (lion/lioness/tiger/tigress).
  // Never consumes the event: selection / hunt orders / tools run exactly as before.
  // Hit test is in screen space so clicks on the body ABOVE the feet (where the
  // tall sprite is drawn) count, not just the ground tile under the animal:
  // the feet project via tileCenterScreen+camera, the box extends up by the
  // animal's drawn height at the current zoom (petting a tall cat at zoom>=0.55).
  const tryPetAtScreen = (p) => {
    const state = app.game?.state;
    const cam = app.renderer.camera;
    const list = state?.civGame;
    if (!Array.isArray(list) || !cam) return null;
    const zoom = cam.zoom || 1;
    let best = null, bestD = Infinity;
    for (const a of list) {
      if (!isPettableAnimal(a)) continue;
      const wp = app.renderer.tileCenterScreen?.(a.x, a.y);
      if (!wp) continue;
      const sp = cam.worldToScreen(wp.x, wp.y);
      const hgt = 56 * zoom * (a.size || 1); // ~drawn sprite height at zoom 1
      const dx = p.x - sp.x, dy = p.y - sp.y;
      if (Math.abs(dx) > 30 * zoom || dy > 6 * zoom || dy < -hgt) continue; // inside sprite box above feet
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) return petWildlifeAnimal(best);
    const t = app.renderer.pickTile(p.x, p.y); // tile-space fallback (e.g. zoomed out)
    return t && inMap(t) ? petWildlifeAt(state, t.x + 0.5, t.y + 0.5) : null;
  };

  const hover = (p, ctrl = false) => {
    const t = app.renderer.pickTile(p.x, p.y);
    app.toasts.setCursor(p.x, p.y);
    if (!inMap(t)) {
      app.renderer.overlay.hover = null;
      return null;
    }
    app.renderer.overlay.hover = t;
    if (t.x !== lastTile.x || t.y !== lastTile.y || ctrl !== lastCtrl) {
      lastTile = t;
      lastCtrl = ctrl;
      // Ctrl is passed on for tools whose preview depends on it (signal Ctrl+drag removes)
      if (app.tool) app.tool.move({ ...t, ctrl });
    }
    return t;
  };

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const p = local(e);
    if (e.pointerType === 'touch') {
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      touches.set(e.pointerId, p);
      if (touches.size >= 2) gestureMulti = true;
      if (touches.size === 2) {
        const [a, b] = Array.from(touches.values());
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        if (selTouch) { selTouch = null; app.rtsController?.cancel?.(); }
        if (rtsDrag) { rtsDrag = false; rtsDownAt = null; app.rtsController?.cancel?.(); }
        if (app.tool && leftDown) app.tool.cancel();
        leftDown = false;
        panning = true; rightPan = false; panX = (a.x + b.x) / 2; panY = (a.y + b.y) / 2; panMoved = 0;
        return;
      }
    }
    // Alt+Click in active multiplayer sends a quick map ping without firing or cancelling active tools.
    if (e.button === 0 && e.altKey && !e.ctrlKey && !e.metaKey && app.mp?.isActiveGame?.()) {
      e.preventDefault();
      const t = app.renderer.pickTile(p.x, p.y);
      if (inMap(t)) {
        const now = Date.now();
        if (now - lastPingAt >= 500) {
          lastPingAt = now;
          app.mp.sendMapPing(t.x, t.y, 'Look here!');
          play('click');
        }
      }
      return;
    }
    if (e.pointerType !== 'touch') {
      try { canvas.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    }
    // Right button: drag pans seamlessly even with an active tool; a stationary right-click (panMoved < 4) cancels the tool on pointerup.
    if (e.button === 2 && leftDown) {
      leftDown = false;
      if (app.tool) app.tool.cancel();
    }
    // W14c Select mode (HUD toggle, touch only): one finger drags a selection box instead of panning.
    if (e.pointerType === 'touch' && !app.tool && touches.size === 1 && app.rtsController?.isActive?.()
        && app.rtsController.touchSelectMode && !app.rtsController.getSelection?.()?.pendingBuildTypeId && !app.splineBuildTool?.isArmed?.()) {
      selTouch = { id: e.pointerId, x: p.x, y: p.y, started: false };
      e.preventDefault();
      return;
    }
    const panButton = e.button === 1 || e.button === 2 || (e.pointerType === 'touch' && !app.tool);
    if (panButton) {
      panning = true; rightPan = e.button === 2; panX = p.x; panY = p.y; panMoved = 0;
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    if (app.splineBuildTool?.isArmed?.()) {
      const w = pickSplineWorld(p);
      if (w) {
        app.splineBuildTool.onClick(w.x, w.y, { shiftKey: !!e.shiftKey });
        app.civRtsHud?.update?.();
      }
      return;
    }
    if (!app.tool && app.rtsController?.isActive?.()) {
      if (app.rtsController.handlePointerDown(p, e)) {
        rtsDrag = true;
        const pre = app.rtsController.getSelection?.();
        // a pending build placement or armed attack-move consumes this click; never open a transit window for it
        rtsDownAt = { x: p.x, y: p.y, shift: !!e.shiftKey, consumed: !!(pre?.pendingBuildTypeId || pre?.attackMoveArmed) };
        return;
      }
    }
    const t = hover(p, !!(e.ctrlKey || e.metaKey));
    if (!t) return;
    leftDown = true;
    downWithTool = !!app.tool;
    if (app.tool) app.tool.down({ ...t, ctrl: !!(e.ctrlKey || e.metaKey), sy: p.y });
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, p);
      if (touches.size === 2) {
        const [a, b] = Array.from(touches.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const prevDist = pinchDist;
        if (pinchDist > 0) zoomBy(d / pinchDist, cx, cy);
        pinchDist = d;
        app.renderer.camera.pan(panX - cx, panY - cy);
        panMoved += Math.abs(panX - cx) + Math.abs(panY - cy) + Math.abs(d - prevDist);
        app.follow(null);
        panX = cx; panY = cy;
        return;
      }
    }
    if (selTouch && selTouch.id === e.pointerId) {
      if (!selTouch.started && Math.hypot(p.x - selTouch.x, p.y - selTouch.y) > TAP_PX) {
        selTouch.started = true;
        app.rtsController.handlePointerDown({ x: selTouch.x, y: selTouch.y }, e);
      }
      if (selTouch.started) app.rtsController.handlePointerMove(p, e);
      return;
    }
    if (panning) {
      app.renderer.camera.pan(panX - p.x, panY - p.y);
      panMoved += Math.abs(panX - p.x) + Math.abs(panY - p.y);
      panX = p.x; panY = p.y;
      if (panMoved > 4) app.follow(null);
      return;
    }
    if (app.splineBuildTool?.isArmed?.()) {
      const w = pickSplineWorld(p);
      if (w) app.splineBuildTool.onPointerMove(w.x, w.y, { shiftKey: !!e.shiftKey });
      return;
    }
    if (rtsDrag) {
      app.rtsController?.handlePointerMove?.(p, e);
      return;
    }
    if (!app.tool && !rtsDrag && app.rtsController?.isActive?.()) app.rtsController.handlePointerMove?.(p, e); // live tree hover
    hover(p, !!(e.ctrlKey || e.metaKey));
    if (leftDown && app.tool && app.tool.drag) app.tool.drag(p); // vertical-drag tools (terraform brush)
  });

  let rtsDownAt = null;

  const releaseCapture = (pointerId) => {
    try {
      if (typeof canvas.hasPointerCapture !== 'function' || canvas.hasPointerCapture(pointerId)) {
        canvas.releasePointerCapture?.(pointerId);
      }
    } catch { /* ignore */ }
  };

  const release = (e) => {
    releaseCapture(e.pointerId);
    touches.delete(e.pointerId);
    if (touches.size < 2) pinchDist = 0;
    if (selTouch && selTouch.id === e.pointerId) {
      const st = selTouch; selTouch = null;
      const q = local(e);
      if (st.started) app.rtsController.handlePointerUp(q, e);
      else {
        if (rtsSelectionEmpty()) tryPetAtScreen(q);
        app.wm?.close?.('tileInfo');
        if (app.rtsController.handleTap?.(q, e) && rtsSelectionEmpty() && transitHit(q)) click(q);
      }
      return;
    }
    // fix 9: one finger of a pinch lifted -> re-anchor the pan origin on the remaining finger and keep panning active (no jump)
    if (e.pointerType === 'touch' && touches.size === 1) {
      const rem = touches.values().next().value;
      panX = rem.x; panY = rem.y;
      panning = true;
      return;
    }
    try {
      const p = local(e);
      if (panning) {
        const wasRightClickSpline = rightPan && panMoved < 4 && !!app.splineBuildTool?.isArmed?.();
        const wasRightClickCancel = rightPan && panMoved < 4 && !!app.tool;
        const wasRightClickRts = rightPan && panMoved < 4 && !app.tool && !!app.rtsController?.isActive?.();
        const wasClick = panMoved < TAP_PX && !gestureMulti && e.pointerType === 'touch' && !app.tool;
        panning = false;
        rightPan = false;
        if (touches.size === 0) gestureMulti = false;
        if (wasRightClickSpline) {
          app.splineBuildTool.onRightClick();
          app.civRtsHud?.update?.();
          app.ui?.refreshToolbar?.();
          return;
        }
        if (wasRightClickCancel) {
          app.setTool(null);
          return;
        }
        if (wasRightClickRts && app.rtsController.handleRightClick(p, e)) {
          return;
        }
        // iPad / touch has no right button: a plain tap selects, or orders selected villagers onto a tree / berry bush.
        if (wasClick && app.rtsController?.isActive?.()) {
          if (rtsSelectionEmpty()) tryPetAtScreen(p);
          app.wm?.close?.('tileInfo'); // drop a stale generic tile popup before selecting the object
          if (app.rtsController.handleTap?.(p, e)) {
            if (rtsSelectionEmpty() && transitHit(p)) click(p); // campaign: vehicle / station / depot
            return;
          }
        }
        if (wasClick) click(p);
        return;
      }
      if (rtsDrag) {
        rtsDrag = false;
        const downAt = rtsDownAt;
        rtsDownAt = null;
        const handled = app.rtsController?.handlePointerUp?.(p, e);
        if (downAt && !downAt.shift && !downAt.consumed && Math.hypot(p.x - downAt.x, p.y - downAt.y) < 4 && rtsSelectionEmpty()) tryPetAtScreen(p);
        app.wm?.close?.('tileInfo');
        // Campaign: a plain tap that selected no unit/building falls through to transit picking (vehicle, station, depot).
        if (handled && downAt && !downAt.shift && !downAt.consumed && Math.hypot(p.x - downAt.x, p.y - downAt.y) < 4 && rtsSelectionEmpty() && transitHit(p)) click(p);
        return;
      }
      if (!leftDown) return;
      leftDown = false;
      const pressedWithTool = downWithTool;
      downWithTool = false;
      const t = app.renderer.pickTile(p.x, p.y);
      if (app.tool) {
        const clamped = clampTile(t);
        // ctrl and the screen point let a station tool open its distant-join picker (ui/tools/transport/joinPicker.js)
        app.tool.up({ ...clamped, ctrl: !!(e.ctrlKey || e.metaKey), cx: e.clientX, cy: e.clientY, sx: p.x, sy: p.y });
        lastTile = { x: -1, y: -1 };
      } else if (!pressedWithTool) click(p);
    } finally {
      if (e.pointerType === 'touch' && touches.size === 0 && app.renderer?.overlay) {
        app.renderer.overlay.hover = null;
      }
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', (e) => {
    releaseCapture(e.pointerId);
    touches.delete(e.pointerId);
    if (touches.size < 2) pinchDist = 0;
    panning = false;
    rightPan = false;
    leftDown = false;
    rtsDrag = false;
    selTouch = null;
    if (touches.size === 0) gestureMulti = false;
    downWithTool = false;
    app.rtsController?.cancel?.();
    if (e.pointerType === 'touch' && touches.size === 0 && app.renderer?.overlay) {
      app.renderer.overlay.hover = null;
    }
    if (app.tool) app.tool.cancel();
  });
  canvas.addEventListener('pointerleave', () => { if (!leftDown && !panning) { app.renderer.overlay.hover = null; app.rtsController?.handlePointerMove?.(null); } });

  const rtsSelectionEmpty = () => {
    const sel = app.rtsController?.getSelection?.();
    return !sel || (!sel.selectedUnitIds?.length && sel.selectedBuildingId == null && sel.selectedTreeTile == null && sel.selectedResourceId == null);
  };

  /** True when the point is over a label, a visible vehicle, or a station/depot tile (not hq/industry/empty ground). */
  const transitHit = (p) => {
    if (labelAt(app.renderer.labelHits, p.x, p.y)) return true;
    if (app.renderer.pickVehicle(p.x, p.y) !== null) return true;
    const t = app.renderer.pickTile(p.x, p.y);
    const b = inMap(t) ? app.game.tile(t.x, t.y).building : null;
    return !!b && (b.type === 'depot' || b.type === 'station');
  };

  /** Click with no tool: vehicle under cursor, else inspect tile. */
  const click = (p) => {
    const sign = labelAt(app.renderer.labelHits, p.x, p.y);
    if (sign && sign.kind === 'sign') { const sg = findSign(app.game.state, sign.id); if (sg) openSignPrompt(app, { id: sg.id, x: sg.x, y: sg.y }); return; }
    if (sign) { app.open(sign.kind, sign.id); return; }
    const vid = app.renderer.pickVehicle(p.x, p.y);
    if (vid !== null) { app.open('vehicle', vid); return; }
    const t = app.renderer.pickTile(p.x, p.y);
    if (!inMap(t)) return;
    // Civ+RTS: a tap/click on bare ground, a unit, civ building, tree or resource node is an RTS select/deselect,
    // never the generic OpenTTD "Grassland Tile" popup (Inspect/Query tool or the HUD Tile Info button opens it explicitly).
    // Transit tiles (station/depot) keep their dedicated windows even in RTS; civ tiles don't.
    if (app.rtsController?.isActive?.() && !app.tool && !transitHit(p)) {
      app.wm?.close?.('tileInfo');
      return;
    }
    if (!app.tool && !transitHit(p) && tryPetAtScreen(p)) return; // petted a cat: no inspect menu
    app.inspectTile(t.x, t.y);
  };

  /** Keep drag endpoints inside the map. */
  const clampTile = (t) => {
    const m = app.game.state.map;
    return { x: Math.max(0, Math.min(m.width - 1, t.x)), y: Math.max(0, Math.min(m.height - 1, t.y)) };
  };

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    // proportional + clamped so trackpads / smooth wheels glide instead of jumping; ctrl+wheel (trackpad pinch) is faster
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
    const k = e.ctrlKey ? 0.01 : 0.0018;
    zoomBy(Math.max(0.8, Math.min(1.25, Math.exp(-dy * k))), p.x, p.y);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (isEditableTarget(target)) return;
    if (e.key !== 'Escape' && !app.tool && app.rtsController?.isActive?.() && app.rtsController.handleKeyDown?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey && e.altKey && !e.metaKey && e.key.toLowerCase() === 'c') { // hidden cheats window (OpenTTD cheat_gui)
      e.preventDefault(); app.open('cheats'); return;
    }
    if (e.ctrlKey && !e.altKey && !e.metaKey && /^Digit[1-9]$/.test(e.code || '')) { // transparency toggles (renderer/core/transparency.js); Ctrl+Shift+1..9 too, browsers keep Ctrl+1..9 for tabs
      e.preventDefault();
      const digit = Number(e.code.slice(5));
      const opt = TRANSPARENCY_OPTIONS[digit - 1];
      // OpenTTD invisibility (setting transparencyInvisibleHides, default off): Ctrl+Shift+1..8 hides the class.
      // Off (default) and Ctrl+digit keep the fade toggle below unchanged.
      if (e.shiftKey && digit <= 8 && getSetting(app.game?.state, 'transparencyInvisibleHides') === true) {
        const hide = (loadTransparency() || {})[opt.id] !== TRANSPARENCY_HIDDEN;
        setTransparencyValue(opt.id, hide ? TRANSPARENCY_HIDDEN : false);
        app.renderer.invalidateGround();
        app.toast?.(`${opt.label} ${hide ? 'hidden' : 'shown'}`, 'info');
        return;
      }
      const on = !(loadTransparency() || {})[opt.id];
      setTransparency(opt.id, on);
      app.renderer.invalidateGround();
      app.toast?.(`${opt.label} transparency: ${on ? 'on' : 'off'}`, 'info');
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) {
      // A shortcut rebound to a modifier combination (ui/prefs/hotkeys.js, e.g. 'ctrl+shift+k'). The fixed
      // Ctrl combinations above (transparency, cheats) win; browser-reserved ones never reach us.
      const combo = keyFromEvent(e);
      const fn = combo ? shortcuts[combo] : null;
      if (fn) { e.preventDefault(); play('click'); fn(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      const age6Banner = typeof document !== 'undefined' && typeof document.querySelector === 'function'
        ? document.querySelector('.age6-unlock-banner')
        : null;
      if (age6Banner) {
        if (typeof age6Banner._dismiss === 'function') age6Banner._dismiss();
        else if (age6Banner.parentNode) age6Banner.parentNode.removeChild(age6Banner);
      } else if (dismissTopToast(app.toasts)) {
        // Dismissed active toast before closing windows
      } else if (app.splineBuildTool?.isArmed?.()) {
        app.splineBuildTool.disarm();
        app.civRtsHud?.update?.();
        app.ui?.refreshToolbar?.();
      } else if (app.tool) {
        app.setTool(null);
      } else if (app.rtsController?.isActive?.() && app.rtsController.cancel()) {
        // Cancelled pending Civ+RTS build placement
      } else if (!app.wm.closeTop()) {
        app.selectStation(null);
      }
      e.preventDefault();
      return;
    }
    if (app.tool && app.tool.key && app.tool.key(e)) { e.preventDefault(); return; }
    // Fixed OpenTTD keys (Delete, C, F1-F4/F7-F10): after the tool so Terraform/line drag keep C,
    // and never on auto-repeat (F1 would otherwise flip pause every repeat).
    if (!e.repeat && runFixedShortcut(app, k, { target })) { e.preventDefault(); return; }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      held.add(k);
      app.follow(null);
      e.preventDefault();
      return;
    }
    if (k === '+' || k === '=') { zoomBy(1.25); return; }
    if (k === '-' || k === '_') { zoomBy(0.8); return; }
    if (k === 'r' && !shortcuts[k]) { // smooth road/rail ribbons on/off (net renderer)
      setNetActive(!netActive());
      app.renderer.invalidateGround();
      app.toast?.(netActive() ? 'Smooth roads and rails: on' : 'Smooth roads and rails: off', 'info');
      e.preventDefault();
      return;
    }
    const fn = shortcuts[k];
    if (fn) { e.preventDefault(); play('click'); fn(); }
  });
  // Hold Tab = fast forward (OpenTTD): runs at the fastest speed while held, back to the set speed on release.
  // Only when the game has focus (body / the map canvas / the main panel, never a dialog, input or button),
  // so Tab keeps moving keyboard focus between controls in dialogs. Paused stays paused.
  const tabGameFocus = (t) => !t || t === document.body || t === canvas
    || !(t.closest && t.closest('.win, dialog, [role="dialog"], button, a, input, select, textarea, [tabindex]'));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const target = /** @type {HTMLElement} */ (e.target);
    if (isEditableTarget(target)) return;
    if (!tabGameFocus(target) || app.tool) return;
    e.preventDefault(); // keeps focus from leaving the game while it is held
    if (app.fastForward !== true) app.setFastForward?.(true);
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Tab' && app.fastForward) app.setFastForward?.(false);
    held.delete(e.key.toLowerCase());
  });
  window.addEventListener('blur', () => {
    held.clear();
    if (app.fastForward) app.setFastForward?.(false);
    // a window switch mid-drag must not leave a panning/left-down state (or a stale tool preview) behind
    panning = false; rightPan = false; panMoved = 0;
    leftDown = false; rtsDrag = false; downWithTool = false;
    app.rtsController?.cancel?.();
    touches.clear(); pinchDist = 0;
    app.tool?.cancel?.();
  });

  return {
    update(dt) {
      if (!held.size) return;
      let dx = 0, dy = 0;
      if (held.has('a') || held.has('arrowleft')) dx -= 1;
      if (held.has('d') || held.has('arrowright')) dx += 1;
      if (held.has('w') || held.has('arrowup')) dy -= 1;
      if (held.has('s') || held.has('arrowdown')) dy += 1;
      if (dx && dy) {
        dx *= Math.SQRT1_2;
        dy *= Math.SQRT1_2;
      }
      if (dx || dy) app.renderer.camera.pan(dx * PAN_SPEED * dt, dy * PAN_SPEED * dt);
    },
  };
}
