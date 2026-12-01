/**
 * Getting started: the small first-run hint window.
 *
 * This is deliberately a short reference, not a tutorial: the Quick Start card
 * (js/ui/quickStartGuide.js) already tracks the step-by-step first route. Each row
 * here is one sentence plus the key/button to press, with an optional "Show me"
 * that performs the action, and the full reference is one click away in Help.
 */
import { el } from '../dom.js';
import { effectiveKeys, currentOverrides, keyLabel } from '../hotkeys.js';

/** Set to '1' when the player chooses "Don't show again" on the getting-started hint. */
export const HELP_DISMISSED_KEY = 'tt.helpDismissed';

/** Label of a rebindable action's current key ('—' when unbound). */
const kl = (hk, id) => keyLabel(hk[id]) || '—';

/** Read the persisted "Don't show again" flag; storage errors count as not dismissed. */
export function helpDismissed(storage = globalThis.localStorage) {
  try {
    return storage?.getItem?.(HELP_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist "Don't show again" (ignores quota/security errors in restricted browsers). */
export function dismissHelp(storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(HELP_DISMISSED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * Short first-run rows. `action` is optional: when it exists the row gets a "Show me" button.
 * Keys are resolved at call time so they follow the player's bindings.
 * @param {any} hk effectiveKeys(currentOverrides())
 */
export function gettingStartedSteps(hk) {
  return [
    {
      id: 'industries',
      title: `Find cargo (${kl(hk, 'win:industries')})`,
      hint: 'Open Industries; a coal mine next to a power station is the classic first route.',
      action: (app) => app.open('industries'),
    },
    {
      id: 'track',
      title: `Lay track or road (${kl(hk, 'tool:rail')} / ${kl(hk, 'tool:road')})`,
      hint: 'Pick Rail or Road, then drag between the two places you want to connect.',
      action: (app) => app.setTool('rail'),
    },
    {
      id: 'station',
      title: `Build a stop (${kl(hk, 'tool:station')})`,
      hint: 'Place a station so its blue catchment covers houses or an industry.',
      action: (app) => app.setTool('station'),
    },
    {
      id: 'vehicle',
      title: `Buy a vehicle (${kl(hk, 'win:vehicles')})`,
      hint: 'Open Vehicles, buy at a depot, add two orders and press Start.',
      action: (app) => app.open('vehicles'),
    },
    {
      id: 'goals',
      title: `Check your goal (${kl(hk, 'win:goals')})`,
      hint: 'Goals shows the current objective and its reward.',
      action: (app) => app.open('goals'),
    },
    {
      id: 'civic',
      title: `Keep towns happy (${kl(hk, 'win:construction')})`,
      hint: 'Open the Construction Hub (Civic) or Landscape > City Building to place a clinic, school or park; higher happiness makes towns grow faster and civic buildings cost monthly upkeep.',
      action: (app) => app.open('construction', { tab: 'city', bldgCat: 'civic' }),
    },
    {
      id: 'zone',
      title: 'Zone R/C/I & check city budget',
      hint: `Paint zones (Landscape > Zone Land) while the R/C/I pill is positive, balance City tax (6% neutral) in Finances (${kl(hk, 'win:finances')}), and check Stats > Contracts (${kl(hk, 'win:contracts')}).`,
      action: (app) => app.setTool('zone'),
    },
  ];
}

/** Compact controls reference rows (the full table lives in Help). */
export function gettingStartedControls(hk) {
  return [
    ['Right-drag / WASD', 'Pan'],
    ['Wheel / + −', 'Zoom'],
    [kl(hk, 'pause'), 'Pause'],
    ['Esc', 'Cancel tool'],
    ['Ctrl+K', 'Find anything'],
  ];
}

/** True on phones/short screens, where the hint opens rolled up as a compact sheet. */
export function isCompactScreen(mq = globalThis.window?.matchMedia) {
  try {
    return !!mq?.('(max-width: 640px), (max-height: 500px)')?.matches;
  } catch {
    return false;
  }
}

/**
 * @param {import('../app.js').App} app
 */
export function openGettingStarted(app) {
  const win = app.wm.open('gettingStarted', {
    title: 'Getting started',
    width: 360,
    className: 'getting-started',
    build(body) {
      const hk = effectiveKeys(currentOverrides());
      const closePanel = () => app.wm.close('gettingStarted');
      const fullHelp = () => { closePanel(); app.open('help'); };

      body.appendChild(el('p.gs-lead', { text: 'A short tour. The Quick Start card (bottom right) tracks your first route automatically.' }));

      const steps = el('ol.gs-steps');
      for (const step of gettingStartedSteps(hk)) {
        const run = () => {
          closePanel();
          step.action(app);
        };
        steps.appendChild(el('li.gs-step', null,
          el('div.gs-step-head', null,
            el('span.gs-step-title', { text: step.title }),
            step.action ? el('button.btn.sm.gs-show', { type: 'button', text: 'Show me', onclick: run }) : null,
          ),
          el('p.gs-step-hint', { text: step.hint }),
        ));
      }
      body.appendChild(el('details.gs-section', { open: true },
        el('summary.gs-summary', { text: 'First steps' }),
        steps,
      ));

      const grid = el('div.kv-grid.gs-keys');
      for (const [k, v] of gettingStartedControls(hk)) grid.append(el('span.kbd', { text: k }), el('span', { text: v }));
      body.appendChild(el('details.gs-section', null,
        el('summary.gs-summary', { text: 'Controls' }),
        grid,
        el('p.small', null, el('button.btn.sm', {
          type: 'button',
          text: 'Find anything…',
          title: 'Search windows, tools and stations (Ctrl+K)',
          onclick: () => { closePanel(); app.commandPalette?.open?.(); },
        })),
      ));

      body.appendChild(el('div.gs-footer', null,
        el('button.btn.primary.sm', { type: 'button', text: 'Full help', onclick: fullHelp }),
        el('button.btn.sm.gs-dismiss', {
          type: 'button',
          text: "Don't show again",
          title: 'Hide this hint on future visits (Help stays in the toolbar)',
          onclick: () => {
            dismissHelp();
            closePanel();
            app.toast('Help stays in the toolbar — press H or use the ? button', 'info');
          },
        }),
      ));
    },
  });
  // Phones/short screens: start rolled up so the map, Quick Start pill and HUD stay visible.
  if (win && isCompactScreen()) win.setShaded?.(true);
  return win;
}
