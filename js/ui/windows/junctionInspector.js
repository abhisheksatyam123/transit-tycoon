/**
 * Junction Inspector window: live traffic-light phase readout, custom phase timers,
 * protected left-turn duration, phase offset, green-wave corridor sync, and optional
 * turn-restriction toggles.
 */
import { el, setText, button } from '../dom.js';
import { kvGrid, heading } from './common.js';
import {
  getJunctionInfo,
  configureTrafficLight,
  syncTrafficLightCorridor,
} from '../../simulation/trafficSignals.js';
import { TURN_LEFT, TURN_ALL } from '../../simulation/laneControl.js';

const CONTROL_LABELS = {
  none: 'None',
  lights: 'Traffic Lights',
  ns_priority: 'N-S Priority',
  ew_priority: 'E-W Priority',
  roundabout: 'Roundabout',
};

const PHASE_LABELS = {
  ns: 'N-S Green',
  ns_left: 'N-S Protected Left',
  ew: 'E-W Green',
  ew_left: 'E-W Protected Left',
};

const MODE_OPTIONS = [
  ['none', 'None'],
  ['lights', 'Traffic Lights'],
  ['priority_ns', 'N-S Priority'],
  ['priority_ew', 'E-W Priority'],
];

const TURN_APPROACHES = [
  ['N', 'North'],
  ['E', 'East'],
  ['S', 'South'],
  ['W', 'West'],
];

/**
 * Build a labeled range slider with live value readout.
 */
function sliderRow(label, min, max, step, onChange) {
  const valEl = el('span.mono', { style: { minWidth: '48px', textAlign: 'right' } });
  const input = /** @type {HTMLInputElement} */ (el('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    style: { flex: '1' },
  }));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    setText(valEl, `${v}t`);
    onChange(v);
  });
  const row = el('div.row', { style: { display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' } },
    el('span.small', { text: label, style: { minWidth: '115px' } }),
    input,
    valEl);
  return {
    row,
    input,
    setValue(v) {
      if (document.activeElement !== input) input.value = String(v);
      setText(valEl, `${v}t`);
    },
  };
}

/**
 * Open a draggable Junction Inspector window for tile (x, y).
 * @param {import('../app.js').App} app
 * @param {number} x
 * @param {number} y
 */
export function openJunctionInspector(app, x, y) {
  const winId = `junction:${x},${y}`;
  return app.wm.open(winId, {
    title: `Junction Inspector (${x}, ${y})`,
    width: 380,
    build(body) {
      const empty = el('div.empty', { text: 'No road at this tile' });
      const content = el('div');

      const kv = kvGrid(content, ['Coordinates', 'Control Mode', 'Live Phase', 'Cycle / Remaining', 'Road Links']);

      // Control mode switcher (when not a roundabout and game supports setIntersectionControl)
      const modeSection = el('div');
      const modeRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
      /** @type {Record<string, HTMLButtonElement>} */
      const modeBtns = {};
      for (const [modeKey, label] of MODE_OPTIONS) {
        const btn = button(label, () => {
          const g = app.game;
          if (!g) return;
          if (typeof g.setIntersectionControl === 'function') {
            const res = g.setIntersectionControl(x, y, modeKey);
            if (res && !res.ok && res.error) setText(statusLine, res.error);
            else setText(statusLine, `Control mode set to ${label}`);
          } else if (g.state && g.state.map) {
            if (modeKey === 'lights') configureTrafficLight(g.state, x, y, { enableIfUnset: true });
          }
        });
        modeBtns[modeKey] = btn;
        modeRow.append(btn);
      }
      modeSection.append(heading('Control Mode'), modeRow);

      // Signal timing controls
      const timingSection = el('div');
      const applyConfig = (patch) => {
        const g = app.game;
        if (!g || !g.state) return;
        const res = typeof g.configureTrafficLight === 'function'
          ? g.configureTrafficLight(x, y, patch)
          : configureTrafficLight(g.state, x, y, patch);
        if (res && !res.ok && res.error) setText(statusLine, res.error);
      };

      const nsSlider = sliderRow('N-S Green', 8, 96, 2, (v) => applyConfig({ nsTicks: v }));
      const ewSlider = sliderRow('E-W Green', 8, 96, 2, (v) => applyConfig({ ewTicks: v }));
      const leftSlider = sliderRow('Protected Left', 0, 32, 2, (v) => applyConfig({ protectedTurnTicks: v }));
      const offsetSlider = sliderRow('Phase Offset', 0, 128, 2, (v) => applyConfig({ offsetTicks: v }));

      const syncBtn = button('Sync Corridor (Green Wave)', () => {
        const g = app.game;
        if (!g || !g.state) return;
        const res = typeof g.syncTrafficLightCorridor === 'function'
          ? g.syncTrafficLightCorridor(x, y)
          : syncTrafficLightCorridor(g.state, x, y);
        if (res && res.ok) {
          setText(statusLine, `Green wave synced across ${res.syncedCount} signalized junction${res.syncedCount === 1 ? '' : 's'}`);
        } else {
          setText(statusLine, (res && res.error) || 'Corridor sync failed');
        }
      }, 'primary');

      const syncRow = el('div.btn-row', { style: { marginTop: '8px' } }, syncBtn);
      timingSection.append(
        heading('Signal Timers'),
        nsSlider.row,
        ewSlider.row,
        leftSlider.row,
        offsetSlider.row,
        syncRow);

      // Optional turn-restriction toggles (shown only if app.game.setTurnRestriction is present)
      const turnSection = el('div');
      const turnRow = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
      /** @type {Record<string, HTMLButtonElement>} */
      const turnBtns = {};
      for (const [dir, label] of TURN_APPROACHES) {
        const btn = button(`No Left (${dir})`, () => {
          const g = app.game;
          if (!g || typeof g.setTurnRestriction !== 'function') return;
          const info = getJunctionInfo(g.state, x, y);
          const mask = info?.turnRules?.[dir] ?? TURN_ALL;
          const nextMask = mask ^ TURN_LEFT;
          const res = g.setTurnRestriction(x, y, dir, nextMask);
          const restricted = (nextMask & TURN_LEFT) === 0;
          if (res && !res.ok && res.error) setText(statusLine, res.error);
          else setText(statusLine, `${label} approach left turn ${restricted ? 'restricted' : 'allowed'}`);
        });
        turnBtns[dir] = btn;
        turnRow.append(btn);
      }
      turnSection.append(heading('Turn Restrictions'), turnRow);

      const statusLine = el('div.small', { style: { marginTop: '8px', opacity: '0.85', minHeight: '16px' } });

      content.append(modeSection, timingSection, turnSection, statusLine);
      body.append(empty, content);

      return () => {
        const g = app.game;
        const info = g && g.state ? getJunctionInfo(g.state, x, y) : null;
        if (!info || !info.hasRoad) {
          empty.style.display = '';
          content.style.display = 'none';
          return;
        }
        empty.style.display = 'none';
        content.style.display = '';

        kv['Coordinates'](`(${info.x}, ${info.y})`);
        kv['Control Mode'](CONTROL_LABELS[info.controlMode] || info.controlMode);
        if (info.phase) {
          kv['Live Phase'](PHASE_LABELS[info.phase.phase] || info.phase.phase);
          kv['Cycle / Remaining'](`${info.phase.cycleTicks}t / ${info.phase.remainingTicks}t left`);
        } else if (info.controlMode === 'roundabout') {
          kv['Live Phase']('Continuous Yield');
          kv['Cycle / Remaining']('—');
        } else if (info.controlMode === 'ns_priority' || info.controlMode === 'ew_priority') {
          kv['Live Phase'](info.controlMode === 'ns_priority' ? 'N-S Priority' : 'E-W Priority');
          kv['Cycle / Remaining']('Yield gap');
        } else {
          kv['Live Phase']('Uncontrolled');
          kv['Cycle / Remaining']('—');
        }
        kv['Road Links'](`${info.degree}-way${info.highway ? ' · Highway' : ''}${info.roundabout ? ' · Roundabout' : ''}`);

        // Show mode switcher only for non-roundabout junctions when supported
        const canSwitchMode = !info.roundabout && info.isJunction && g && typeof g.setIntersectionControl === 'function';
        modeSection.style.display = canSwitchMode ? '' : 'none';
        if (canSwitchMode) {
          const activeRaw = info.controlMode === 'ns_priority' ? 'priority_ns'
            : info.controlMode === 'ew_priority' ? 'priority_ew'
              : info.controlMode;
          for (const [k, btn] of Object.entries(modeBtns)) {
            btn.classList.toggle('active', k === activeRaw);
          }
        }

        // Show signal timers only when traffic lights are active
        const isLights = info.controlMode === 'lights';
        timingSection.style.display = isLights ? '' : 'none';
        if (isLights) {
          nsSlider.setValue(info.config.nsTicks);
          ewSlider.setValue(info.config.ewTicks);
          leftSlider.setValue(info.config.protectedTurnTicks);
          offsetSlider.setValue(info.config.offsetTicks);
        }

        // Show turn restrictions only if game exposes setTurnRestriction
        const hasTurnApi = Boolean(g && typeof g.setTurnRestriction === 'function' && info.isJunction);
        turnSection.style.display = hasTurnApi ? '' : 'none';
        if (hasTurnApi) {
          for (const [dir, btn] of Object.entries(turnBtns)) {
            const mask = info.turnRules?.[dir] ?? TURN_ALL;
            const restricted = (mask & TURN_LEFT) === 0;
            btn.classList.toggle('active', restricted);
          }
        }
      };
    },
  });
}
