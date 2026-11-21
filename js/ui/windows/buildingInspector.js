/**
 * City Building Inspector window: displays placed city building details including
 * footprint, category, construction stage & progress bar, residents/jobs, supply-chain
 * recipe inputs/outputs, active shortage alerts, local noise/pollution, service coverage,
 * and a Demolish Building action.
 */
import { el, setText, button, bar, setBar } from '../dom.js';
import { kvGrid, heading } from './common.js';
import { BUILDING_STAGES } from '../../simulation/cityBuildings.js';
import { getBuildingInspection } from '../../simulation/cityServices.js';
import { SUPPLY_RESOURCE_BY_ID } from '../../config/supplyChain.js';

function titleCase(str) {
  return String(str || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatResourceList(map) {
  if (!map || typeof map !== 'object') return 'None';
  const keys = Object.keys(map);
  if (keys.length === 0) return 'None';
  return keys.map((id) => {
    const spec = SUPPLY_RESOURCE_BY_ID[id];
    const label = (spec && spec.name) || titleCase(id);
    const unit = spec && spec.unit ? spec.unit : '';
    return `${label} ×${map[id]}${unit}`;
  }).join(', ');
}

function formatStage(stage) {
  const name = BUILDING_STAGES[stage] || 'complete';
  return titleCase(name);
}

/**
 * Open a draggable City Building Inspector window for tile `(x, y)`.
 *
 * @param {import('../app.js').App} app
 * @param {number} x
 * @param {number} y
 */
export function openCityBuildingInspector(app, x, y) {
  const initial = app && app.game && app.game.state
    ? getBuildingInspection(app.game.state, x, y)
    : null;
  const initialTitle = initial ? `Building: ${initial.name}` : 'Building Inspector';

  return app.wm.open('cityBuildingInspector', {
    title: initialTitle,
    width: 380,
    build(body) {
      const empty = el('div.empty', { text: 'No city building at this tile' });
      const content = el('div');

      const headerTitle = el('div.bldg-title', {
        style: { fontWeight: '600', fontSize: '14px', marginBottom: '6px' },
      });

      const kv = kvGrid(content, [
        'Footprint',
        'Category',
        'Origin',
        'Residents / Jobs',
        'Local Noise',
        'Local Pollution',
      ]);

      // Construction stage & progress bar
      const progressSection = el('div', { style: { marginTop: '8px' } });
      const progressLabel = el('div.small.mono', { style: { marginBottom: '4px' } });
      const progressBar = bar(0, '#3b82f6');
      progressSection.append(heading('Construction'), progressLabel, progressBar);

      // Supply-chain recipe section
      const recipeSection = el('div', { style: { marginTop: '8px' } });
      const recipeKv = kvGrid(recipeSection, ['Inputs', 'Outputs', 'Export Value']);
      recipeSection.insertBefore(heading('Supply Chain Recipe'), recipeSection.firstChild);

      // Active shortage alert banner
      const shortageBox = el('div.shortage-alert', {
        style: {
          marginTop: '8px',
          padding: '6px 8px',
          borderRadius: '4px',
          background: 'rgba(220, 38, 38, 0.15)',
          border: '1px solid rgba(220, 38, 38, 0.45)',
          color: '#fca5a5',
          fontSize: '12px',
          display: 'none',
        },
      });

      // Local service bonuses section
      const serviceSection = el('div', { style: { marginTop: '8px' } });
      const serviceText = el('div.small.mono');
      serviceSection.append(heading('City Services'), serviceText);

      // Actions & status feedback
      const statusLine = el('div.small', {
        style: { marginTop: '6px', opacity: '0.85', minHeight: '16px' },
      });

      let currentOriginX = initial ? initial.originX : x;
      let currentOriginY = initial ? initial.originY : y;

      const demolishBtn = button('Demolish Building', () => {
        const g = app && app.game;
        if (!g || typeof g.demolishCityBuilding !== 'function') {
          setText(statusLine, 'Demolition unavailable');
          return;
        }
        const res = g.demolishCityBuilding(currentOriginX, currentOriginY);
        if (res && res.ok) {
          setText(statusLine, 'Building demolished');
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Failed to demolish building');
        }
      }, 'danger');

      const actionRow = el('div.btn-row', { style: { marginTop: '10px' } }, demolishBtn);

      content.insertBefore(headerTitle, content.firstChild);
      content.append(progressSection, recipeSection, shortageBox, serviceSection, actionRow, statusLine);
      body.append(empty, content);

      function refresh() {
        const g = app && app.game;
        const info = g && g.state ? getBuildingInspection(g.state, x, y) : null;
        if (!info) {
          empty.style.display = '';
          content.style.display = 'none';
          return;
        }

        empty.style.display = 'none';
        content.style.display = '';
        currentOriginX = info.originX;
        currentOriginY = info.originY;

        setText(headerTitle, info.name);
        kv['Footprint'](`${info.w}×${info.h} (${info.w * info.h} tiles)`);
        kv['Category'](titleCase(info.category));
        kv['Origin'](`(${info.originX}, ${info.originY})`);
        kv['Residents / Jobs'](`${info.pop} pop / ${info.jobs} jobs`);
        kv['Local Noise'](`${info.localNoise} / 100`);
        kv['Local Pollution'](`${info.localPollution} / 100`);

        const pct = Math.max(0, Math.min(100, Math.round(info.progress)));
        setText(progressLabel, `${formatStage(info.stage)} (${pct}%)`);
        setBar(progressBar, pct / 100, info.stage >= 3 ? '#22c55e' : '#3b82f6');

        if (info.recipe) {
          recipeSection.style.display = '';
          recipeKv['Inputs'](formatResourceList(info.recipe.inputs));
          recipeKv['Outputs'](formatResourceList(info.recipe.outputs));
          recipeKv['Export Value'](info.recipe.exportValue ? `$${info.recipe.exportValue}/cycle` : 'Internal');
        } else {
          recipeSection.style.display = 'none';
        }

        if (info.shortage && Array.isArray(info.shortage.missing) && info.shortage.missing.length > 0) {
          shortageBox.style.display = '';
          const parts = info.shortage.missing.map((resId) => {
            const spec = SUPPLY_RESOURCE_BY_ID[resId];
            const label = (spec && spec.name) || titleCase(resId);
            const deficit = info.shortage.deficits && info.shortage.deficits[resId];
            return deficit != null ? `${label} (-${deficit})` : label;
          });
          setText(shortageBox, `Shortage Alert: Missing ${parts.join(', ')}`);
        } else {
          shortageBox.style.display = 'none';
        }

        const sb = info.serviceBonuses || { providesRadius: 0, health: 0, education: 0, recreation: 0 };
        const radiusNote = sb.providesRadius > 0 ? `Provides radius ${sb.providesRadius}t · ` : '';
        setText(
          serviceText,
          `${radiusNote}Health ${sb.health}% · Education ${sb.education}% · Parks ${sb.recreation}%`,
        );
      }

      refresh();
      return refresh;
    },
  });
}
