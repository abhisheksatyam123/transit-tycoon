/**
 * Help window: concise tutorial and controls reference.
 */
import { el } from '../dom.js';
import { effectiveKeys, currentOverrides, keyLabel } from '../hotkeys.js';
import { helpDiagramSvg, svgBox } from '../illustrations.js';

/** Label of a rebindable action's current key ('—' when unbound), so hints follow the user's bindings. */
const kl = (hk, id) => keyLabel(hk[id]) || '—';

/** Tutorial steps; the key names come from the current bindings (hk = effectiveKeys). Goals text is filled in by goalsText(). */
function stepsFor(hk) {
  return [
    ['Find a cargo chain', `Open Industries (${kl(hk, 'win:industries')}). A Coal Mine → Power Station pair 10–30 tiles apart is the classic first route (if none is close, try a short truck route or a New Game with another seed). Double-click an entry to jump there.`],
    ['Build two stations', `Pick Station (${kl(hk, 'tool:station')}). R rotates, [ and ] change the length. The blue area is the catchment: the mine must be inside it at one end, the power station at the other. The station window lists what it accepts.`],
    ['Connect with rail', `Pick Rail (${kl(hk, 'tool:rail')}) and drag from one station end to the other. Track goes along x first, then y — drag several shorter pieces for curves. Green preview = OK (cost shown), red = blocked.`],
    ['Build a depot', `Pick Rail Depot (${kl(hk, 'tool:railDepot')}), press R until the exit faces your track, and place it next to the line so the exit connects.`],
    ['Buy a train', 'Click the depot → Buy vehicle. Choose an engine, Hopper Wagons for coal, and a few wagons.'],
    ['Set orders', 'In the Orders window: + Add stop → click the mine station, then + Add stop → the power station. Set the mine order load to "Full load". Press Start.'],
    ['Earn money', `You are paid on delivery: farther and faster pays more. Watch income pop up and check Finances (${kl(hk, 'win:finances')}). Borrow if needed — interest is charged monthly.`],
    [`Goals (${kl(hk, 'win:goals')})`, null], // scenario-specific text: see goalsText()
    ['Grow', 'Run buses between two towns (Road, Bus Stop, Road Depot). Serving towns makes them grow. Deliver goods from secondary industries to towns.'],
  ];
}

/** City sim reference items; key names follow current bindings (hk = effectiveKeys). */
function citySimFor(hk) {
  return [
    ['Town growth & happiness', 'Towns grow faster when served by your stations and when happy (Happy pill in the HUD).'],
    ['Civic buildings & upkeep', 'Happiness comes from civic buildings (clinics, schools and parks via Landscape > City Building or the Happy HUD pill, which opens the Construction Hub), low pollution/traffic and moderate taxes. Completed civic buildings cost monthly Services upkeep in Finances.'],
    ['City taxes', `Set City tax in Finances (${kl(hk, 'win:finances')}; 6% is neutral). Taxes earn monthly money from served towns and city buildings, while high rates hurt happiness and R/C/I demand.`],
    ['Zones & R/C/I demand', `Paint Residential, Commercial or Industrial zones next to roads with Landscape > Zone Land (or open the Construction Hub via Stats > Construction, ${kl(hk, 'win:construction')}). Zones develop only while the R/C/I HUD pill shows positive demand.`],
    ['Contracts', `Open Stats > Contracts (${kl(hk, 'win:contracts')}) to accept timed delivery and traffic-relief goals for bonus rewards.`],
  ];
}

/** Controls reference rows; the key column follows the current bindings (hk = effectiveKeys). */
function keysFor(hk) {
  return [
    ['Right / middle drag, WASD, arrows', 'Pan'], ['Wheel, + / -', 'Zoom'], [kl(hk, 'pause'), 'Pause'],
    [`${kl(hk, 'tool:rail')} – ${kl(hk, 'tool:query')}`, 'Build tools'], [kl(hk, 'tool:airport'), 'Airport (6×4, R rotates runway; other airport types in the Air group)'], ['R', 'Rotate station / depot'], ['[ ]', 'Station length'],
    ['Esc', 'Cancel tool / close window'],
    [['win:vehicles', 'win:finances', 'win:towns', 'win:stations', 'win:industries', 'win:news', 'win:goals', 'win:help', 'win:load'].map((id) => kl(hk, id)).join(' '), 'Vehicles, Finances, Towns, Stations, Industries, News, Goals, Help, Load'],
    [`${kl(hk, 'win:map')} ${kl(hk, 'win:graphs')}`, 'Map (terrain, industries, routes, vehicles, towns), Company graphs and league'],
    [`${kl(hk, 'tool:terraform')} (C cycles) ${kl(hk, 'tool:plant')}`, 'Terraform raise / lower / level, Plant trees'],
    [kl(hk, 'graphics'), 'Toggle graphics: OpenGFX / Procedural'], [kl(hk, 'lastNews'), 'Last news message (press again for older ones; also click the news ticker)'],
    [kl(hk, 'sound'), 'Mute sound'], ['Click map', 'Inspect tile, station, depot, vehicle'],
  ];
}

/** Generic goals text; the Goals window key follows the current binding. */
const genericGoals = (hk) => `The Goals window (${kl(hk, 'win:goals')}) shows your company objective and its progress; reach it before the deadline.`;

/** Goals step text for the running game. */
function goalsText(app, hk) {
  return genericGoals(hk);
}

/** Build a styled `.ui-diagram-card` container with an inline SVG schematic. */
function diagramCard(title, kind) {
  const svg = svgBox('ui-diagram-box', helpDiagramSvg(kind));
  return el('div.ui-diagram-card', null,
    el('div.ui-diagram-card-title', { text: title }),
    svg,
  );
}

/**
 * @param {import('../app.js').App} app
 */
export function openHelp(app) {
  return app.wm.open('help', {
    title: 'Help & reference',
    width: 460,
    className: 'help',
    build(body) {
      const hk = effectiveKeys(currentOverrides());
      // Getting started: the tutorial steps, now under an explicit section header instead of
      // being a 790px wall of text at the top of the window.
      body.appendChild(el('details.help-section', { open: true },
        el('summary.win-h.help-summary', { text: 'Getting started' }),
        diagramCard('First Route Schematic', 'first_route'),
        el('p.lead', { text: 'Build a transport company: connect industries and towns with rail and road, run vehicles with orders, and make a profit.' }),
        (() => {
          const ol = el('ol.steps');
          for (const [t, d] of stepsFor(hk)) ol.appendChild(el('li', null, el('b', { text: t + '. ' }), d ?? goalsText(app, hk)));
          return ol;
        })(),
      ));

      body.appendChild(el('details.help-section', null,
        el('summary.win-h.help-summary', { text: 'City sim' }),
        diagramCard('City Growth Loop', 'city_loop'),
        el('p.lead', { text: 'New games default to the City sim play style, linking town growth, civic services, taxes, zoning and contracts.' }),
        (() => {
          const ul = el('ul.help-tips');
          for (const [t, d] of citySimFor(hk)) ul.appendChild(el('li', null, el('b', { text: t + '. ' }), d));
          return ul;
        })(),
      ));

      body.appendChild(el('details.help-section', null,
        el('summary.win-h.help-summary', { text: 'Republic mode' }),
        diagramCard('Republic Day-1 Sequence', 'republic_day1'),
        el('p.lead', { text: 'In Republic Mode, build a self-sufficient planned economy: connect Border Customs, raise a Construction Office, and secure utilities before winter frost.' }),
        el('ul.help-tips', null,
          el('li', null, el('b', { text: 'Border Customs. ' }), 'Connect starter streets to East/West Border Customs for imports and hard-currency exports.'),
          el('li', null, el('b', { text: 'Construction Office. ' }), 'Place your first Construction Office (auto-completes with starter vehicles) so brigades can construct facilities.'),
          el('li', null, el('b', { text: 'Utilities before Frost. ' }), 'Build Starter Housing with Power, Water, and Heating Plants and monitor Utility Lenses (Alt+1..6).'),
        ),
      ));

      body.appendChild(el('details.help-section', null,
        el('summary.win-h.help-summary', { text: 'Nation mode' }),
        diagramCard('Nation Frontier Progression', 'nation_day1'),
        el('p.lead', { text: 'In Nation Mode, guide a frontier settlement from the Stone Age to the Modern Era through resource extraction and research.' }),
        el('ul.help-tips', null,
          el('li', null, el('b', { text: 'Geological Deposits. ' }), 'Toggle the Deposits Lens (Alt+5) to locate timber, stone, clay, and ore seams.'),
          el('li', null, el('b', { text: 'Extractors & Shelter. ' }), 'Place starter extractors and Mudbrick Huts so citizens can harvest raw materials.'),
          el('li', null, el('b', { text: 'Elder Circle & Eras. ' }), 'Build an Elder Circle to generate Research Points and advance through historical eras in the Nation Hub.'),
        ),
      ));

      // Controls: scannable key/value table, same content as before, folded so the
      // reference window opens small instead of showing a 790px wall of text.
      const grid = el('div.kv-grid.keys');
      for (const [k, v] of keysFor(hk)) grid.append(el('span.kbd', { text: k }), el('span', { text: v }));
      grid.append(el('span.kbd', { text: keyLabel(hk['win:hotkeys']) }), el('span', { text: 'Keyboard shortcuts (this list is editable)' }));
      body.appendChild(el('details.help-section', null,
        el('summary.win-h.help-summary', { text: 'Controls' }),
        grid,
        el('p.small', null, el('button.btn', { type: 'button', text: 'Keyboard shortcuts…', title: 'View and change the keys', onclick: () => app.open('hotkeys') })),
      ));

      body.appendChild(el('details.help-section', null,
        el('summary.win-h.help-summary', { text: 'Tips' }),
        el('ul.help-tips', null,
          el('li', { text: 'Click the map to inspect a tile, station, depot or vehicle.' }),
          el('li', { text: 'The Quick Start card (bottom right) ticks off the first route automatically.' }),
          el('li', { text: 'The game auto-saves regularly (and when the tab is hidden).' }),
        ),
        el('p.muted.small', { text: 'Transit Tycoon JS is original code inspired by the gameplay of OpenTTD.' }),
      ));
    },
  });
}
