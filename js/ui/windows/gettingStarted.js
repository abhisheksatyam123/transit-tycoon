/**
 * Getting started: the small first-run hint window (mode-aware for Classic, Republic, and Nation).
 *
 * This is deliberately a short reference, not a tutorial: the Quick Start card
 * (js/ui/quickStartGuide.js) already tracks the step-by-step first route. Each row
 * here is one sentence plus the key/button to press, with an optional "Show me"
 * that performs the action, and the full reference is one click away in Help.
 */
import { el } from '../dom.js';
import { effectiveKeys, currentOverrides, keyLabel } from '../hotkeys.js';
import { getSetting } from '../../simulation/settings.js';
import { HELP_DISMISSED_KEY, helpDismissed, setHelpDismissed, dismissHelp } from '../helpPrefs.js';
import { helpDiagramSvg, svgBox } from '../illustrations.js';

export { HELP_DISMISSED_KEY, helpDismissed, setHelpDismissed, dismissHelp };

/** Label of a rebindable action's current key ('—' when unbound). */
const kl = (hk, id) => keyLabel(hk[id]) || '—';

/**
 * Short first-run rows. `action` is optional: when it exists the row gets a "Show me" button.
 * Keys are resolved at call time so they follow the player's bindings.
 * Branches on `republicMode` and `nationMode` when `state` is supplied; defaults to Classic steps.
 * @param {any} hk effectiveKeys(currentOverrides())
 * @param {object|null} [state]
 */
export function gettingStartedSteps(hk, state = null) {
  if (state && state.nation && state.nation.enabled) {
    return [
      {
        id: 'nation_hub',
        title: 'Open the Nation Hub',
        hint: 'Track raw timber, stone, and clay stockpiles, citizen needs, and your current Era progress.',
        action: (app) => app.open('nationHub'),
      },
      {
        id: 'nation_extractors',
        title: 'Build Starter Extractors & Shelter',
        hint: 'Open the Nation Build Palette to place a Lumber Camp, Quarry, and starter housing near your frontier hub.',
        action: (app) => app.open('nationBuildPalette'),
      },
      {
        id: 'nation_elder',
        title: 'Raise an Elder Circle & Begin Research',
        hint: 'Researching early technologies unlocks agriculture, metallurgy, roads, and higher eras.',
        action: (app) => app.open('nationHub'),
      },
      {
        id: 'nation_roads',
        title: `Connect stockpiles (${kl(hk, 'tool:road')})`,
        hint: 'Lay starter tracks and roads so logistics haulers deliver materials to active construction sites.',
        action: (app) => app.setTool('road'),
      },
    ];
  }

  if (state && getSetting(state, 'republicMode') === true) {
    return [
      {
        id: 'rep_customs',
        title: `Connect Border Customs (${kl(hk, 'tool:road')})`,
        hint: 'Run 2-lane starter streets from East and West Border Customs — they are your lifeline for imports and foreign exchange.',
        action: (app) => app.setTool('road'),
      },
      {
        id: 'rep_office',
        title: 'Commission a Construction Office',
        hint: 'Place your first Construction Office (auto-completes with starter Excavator & Crane) so brigades can raise new facilities.',
        action: (app) => app.open('buildingCatalog'),
      },
      {
        id: 'rep_utilities',
        title: 'Secure Power, Water & Heating before Frost',
        hint: 'Place starter housing with a Power Plant, Water Pump, and Heating Plant so citizens survive their first winter.',
        action: (app) => app.setTool('cityBuilding'),
      },
      {
        id: 'rep_trade',
        title: 'Open Trade & State Budget',
        hint: 'Balance local currency and Western hard currency via border exports, and watch hard-currency debt closely.',
        action: (app) => app.open('trade'),
      },
      {
        id: 'rep_plan',
        title: `Review Five-Year Plan Directives (${kl(hk, 'win:goals')})`,
        hint: 'Follow State Planning directives and research Tech Tree milestones to advance from Age I through Age VI.',
        action: (app) => app.open('goals'),
      },
    ];
  }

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
  const state = app?.game?.state || null;
  const isNation = Boolean(state && state.nation && state.nation.enabled);
  const isRepublic = Boolean(state && getSetting(state, 'republicMode') === true);
  const leadText = isNation
    ? 'Chief Founder briefing: carve a civilization out of raw wilderness from the Stone Age to the Modern Era.'
    : isRepublic
      ? 'Chief Planner briefing: secure border customs, utilities, and heating before winter arrives.'
      : 'A short tour. The Quick Start card (bottom right) tracks your first route automatically.';

  const win = app.wm.open('gettingStarted', {
    title: isNation ? 'Frontier Briefing' : isRepublic ? 'Chief Planner Briefing' : 'Getting started',
    width: 360,
    className: 'getting-started',
    build(body) {
      const hk = effectiveKeys(currentOverrides());
      const closePanel = () => app.wm.close('gettingStarted');
      const fullHelp = () => { closePanel(); app.open('help'); };

      body.appendChild(el('p.gs-lead', { text: leadText }));

      const steps = el('ol.gs-steps');
      for (const step of gettingStartedSteps(hk, state)) {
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
      const diagramKind = isNation ? 'nation_day1' : isRepublic ? 'republic_day1' : 'first_route';
      const diagramTitle = isNation
        ? 'Nation Frontier Flow'
        : isRepublic
          ? 'Republic Day-1 Flow'
          : 'First Route Schematic';
      const diagramCard = el('div.ui-diagram-card', null,
        el('div.ui-diagram-card-title', { text: diagramTitle }),
        svgBox('ui-diagram-box', helpDiagramSvg(diagramKind)),
      );

      body.appendChild(el('details.gs-section', { open: true },
        el('summary.gs-summary', { text: 'First steps' }),
        diagramCard,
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
