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
import { workforceEnabled } from '../../simulation/workforce.js';
import { physicalResourcesEnabled, STORAGE_CAP } from '../../simulation/supplyChain.js';
import { powerStatus } from '../../simulation/powerGrid.js';
import { waterStatus } from '../../simulation/waterNetwork.js';
import { publicServicesEnabled, serviceStatus } from '../../simulation/publicServices.js';
import { LOGISTICS_BUILDING_BY_ID } from '../../config/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { fuelEnabled } from '../../simulation/fuel.js';
import {
  materialConstructionEnabled,
  siteImportCost,
  buyImportsForSite,
} from '../../simulation/constructionSites.js';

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
      // Workers row: shown only with the workforce setting on and for buildings that have jobs (see refresh)
      const workersValue = el('span.kv-value.mono');
      const workersRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Workers' }), workersValue);
      content.appendChild(workersRow);
      // Storage row: shown only with the physical-resources setting on and for buildings that have a recipe (see refresh)
      const storageValue = el('span.kv-value.mono');
      const storageRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Storage' }), storageValue);
      content.appendChild(storageRow);
      // Power row (powerGrid): plants show generation, consumers show their grid ratio (see refresh)
      const powerValue = el('span.kv-value.mono');
      const powerRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Power' }), powerValue);
      content.appendChild(powerRow);
      // Water row (waterNetwork): pumps show their rating, towers their stored water, plants their
      // cleaning rating, consumers their network ratio (see refresh)
      const waterValue = el('span.kv-value.mono');
      const waterRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Water' }), waterValue);
      content.appendChild(waterRow);
      // Materials row (material construction): delivered / required per site resource (see refresh)
      const materialsValue = el('span.kv-value.mono');
      const materialsRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Materials' }), materialsValue);
      content.appendChild(materialsRow);
      // Fire damage row (publicServices): a building burnt by an uncovered fire runs at half output
      // (DAMAGED_OUTPUT_RATIO) until a fire station covers it again and the owner pays the repair.
      const damageValue = el('span.kv-value.mono');
      const damageRow = el('div.kv-grid', { style: { display: 'none' } }, el('span.kv-label', { text: 'Fire damage' }), damageValue);
      content.appendChild(damageRow);
      // Public services group (publicServices): police / fire / health / education coverage of this
      // building, 0..100% ("Not covered" at 0). Only with the setting on and a finished building.
      const servicesWrap = el('div', { style: { display: 'none', marginTop: '4px' } });
      const servicesKv = kvGrid(servicesWrap, ['Police', 'Fire', 'Health', 'Education']);
      servicesWrap.insertBefore(heading('Public Services'), servicesWrap.firstChild);
      content.appendChild(servicesWrap);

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
      let currentRec = null;

      // Material construction: buy the outstanding materials at import prices (pay-to-build).
      const buyImportsBtn = button('Buy imports', () => {
        const g = app && app.game;
        if (!g || !g.state || !currentRec) {
          setText(statusLine, 'Imports unavailable');
          return;
        }
        const res = buyImportsForSite(g.state, currentRec);
        if (res && res.ok) {
          setText(statusLine, res.cost > 0 ? `Imported materials for $${res.cost}` : 'No materials outstanding');
          refresh();
        } else {
          setText(statusLine, (res && res.error) || 'Import failed');
        }
      }, 'primary');
      buyImportsBtn.style.display = 'none';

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

      const actionRow = el('div.btn-row', { style: { marginTop: '10px' } }, buyImportsBtn, demolishBtn);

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
        const showWorkers = workforceEnabled(g.state) && info.jobs > 0 && info.stage === 3; // sites have no staff yet
        workersRow.style.display = showWorkers ? '' : 'none';
        if (showWorkers) {
          const rec = g.state.workforce && g.state.workforce.byBuilding ? g.state.workforce.byBuilding[info.id] : null;
          const staffed = rec ? rec.staffed : 0;
          const skilledShort = rec && rec.skilledShort > 0 ? ` · needs ${rec.skilledShort} skilled` : '';
          setText(workersValue, (staffed > 0 ? `${staffed} / ${info.jobs}` : 'No workers can reach this building') + skilledShort);
        }

        // Storage row (physical resources): own stock of every recipe input and output, qty / cap
        let rec = null;
        const allBuildings = Array.isArray(g.state.cityBuildings) ? g.state.cityBuildings : [];
        if (info.id != null) rec = allBuildings.find((b) => b && b.id === info.id) || null;
        if (!rec) rec = allBuildings.find((b) => b && b.originX === info.originX && b.originY === info.originY) || null;
        currentRec = rec;
        // Logistics buildings (warehouse, distribution office) have no recipe but hold stock of any
        // resource; the fuel depot does the same with its own 300-unit cap (storageCap, R11).
        const logistics = rec ? LOGISTICS_BUILDING_BY_ID[rec.buildingId] : null;
        const storeSpec = rec ? (CITY_BUILDING_BY_ID[rec.buildingId] || null) : null;
        const storageSpec = logistics || (storeSpec && storeSpec.storageCap ? storeSpec : null);
        const cap = storageSpec && storageSpec.storageCap ? storageSpec.storageCap : STORAGE_CAP;
        const showStorage = physicalResourcesEnabled(g.state) && (!!info.recipe || !!storageSpec);
        storageRow.style.display = showStorage ? '' : 'none';
        if (showStorage) {
          const storage = rec && rec.storage && typeof rec.storage === 'object' ? rec.storage : {};
          const ids = [];
          const resIds = info.recipe
            ? [...Object.keys(info.recipe.inputs || {}), ...Object.keys(info.recipe.outputs || {})]
            : Object.keys(storage).filter((k) => (storage[k] || 0) > 0);
          for (const resId of resIds) if (!ids.includes(resId)) ids.push(resId);
          // A fuel depot with the fuel setting on always shows its tank, even when empty.
          if (storageSpec && storageSpec.accepts && fuelEnabled(g.state)) {
            for (const resId of Object.keys(storageSpec.accepts)) if (!ids.includes(resId)) ids.push(resId);
          }
          setText(storageValue, ids.length === 0 ? 'None' : ids.map((resId) => {
            const spec = SUPPLY_RESOURCE_BY_ID[resId];
            const label = (spec && spec.name) || titleCase(resId);
            return `${label} ${storage[resId] || 0}/${cap}`;
          }).join(', '));
        }

        // Power row (powerGrid): "Powered 100%" / "Brown-out 62%" / "No power (...)" for consumers,
        // "Generating X / capacity" for plants, a link note for substations.
        const power = powerStatus(g.state, info.id);
        powerRow.style.display = power && power.kind !== 'none' && info.stage === 3 ? '' : 'none';
        if (power && power.kind !== 'none' && info.stage === 3) {
          if (power.kind === 'plant') {
            const cap = Math.round(power.capacity);
            setText(powerValue, power.generating > 0 ? `Generating ${Math.round(power.generating)} / ${cap}` : `Idle (no fuel or workers) / ${cap}`);
          } else if (power.kind === 'substation') {
            setText(powerValue, 'Distributing power');
          } else {
            const pct = Math.round(power.ratio * 100);
            if (power.ratio >= 0.999) setText(powerValue, 'Powered 100%');
            else if (power.ratio > 0) setText(powerValue, `Brown-out ${pct}%`);
            else setText(powerValue, power.covered ? 'No power (no plant supply)' : 'No power (no substation in reach)');
          }
        }

        // Water row (waterNetwork): "Supplied 100%" / "Shortage 40%" / "Dry (no tower in reach)"
        // for consumers, "Pumping X / capacity" for pumps, "Storing X / capacity" for towers and a
        // cleaning note for sewage plants.
        const water = waterStatus(g.state, info.id);
        waterRow.style.display = water && water.kind !== 'none' && info.stage === 3 ? '' : 'none';
        if (water && water.kind !== 'none' && info.stage === 3) {
          if (water.kind === 'pump') {
            const cap = Math.round(water.capacity);
            setText(waterValue, water.pumping > 0 ? `Pumping ${Math.round(water.pumping)} / ${cap}` : `Idle (no workers) / ${cap}`);
          } else if (water.kind === 'tower') {
            setText(waterValue, `Storing ${Math.round(water.stored)} / ${Math.round(water.capacity)}`);
          } else if (water.kind === 'plant') {
            setText(waterValue, 'Cleaning');
          } else {
            const pct = Math.round(water.ratio * 100);
            if (water.ratio >= 0.999) setText(waterValue, 'Supplied 100%');
            else if (water.ratio > 0) setText(waterValue, `Shortage ${pct}%`);
            else setText(waterValue, water.covered ? 'No water (no pump supply)' : 'Dry (no tower in reach)');
          }
        }

        // Materials row (material construction): every required resource as "Name delivered/required"
        const showMaterials = materialConstructionEnabled(g.state) && !!rec && !!rec.site && rec.stage < 3;
        materialsRow.style.display = showMaterials ? '' : 'none';
        // Fire damage (publicServices): only meaningful for a finished building that lost a fire.
        const damaged = publicServicesEnabled(g.state) && info.stage === 3 && info.damaged === true;
        damageRow.style.display = damaged ? '' : 'none';
        if (damaged) setText(damageValue, '50% output until a fire station covers it');
        let importCost = 0;
        if (showMaterials) {
          importCost = siteImportCost(rec);
          const required = rec.site.required && typeof rec.site.required === 'object' ? rec.site.required : {};
          const delivered = rec.site.delivered && typeof rec.site.delivered === 'object' ? rec.site.delivered : {};
          const ids = Object.keys(required);
          setText(materialsValue, ids.length === 0 ? 'None' : ids.map((resId) => {
            const spec = SUPPLY_RESOURCE_BY_ID[resId];
            const label = (spec && spec.name) || titleCase(resId);
            return `${label} ${delivered[resId] || 0}/${required[resId]}`;
          }).join(', '));
        }
        buyImportsBtn.style.display = showMaterials && importCost > 0 ? '' : 'none';

        // Public services group (publicServices): coverage of the services this building needs.
        const showServices = publicServicesEnabled(g.state) && info.stage === 3;
        servicesWrap.style.display = showServices ? '' : 'none';
        if (showServices) {
          const svc = serviceStatus(g.state, info.id);
          const fmtSvc = (v) => (v >= 0.999 ? '100%' : (v > 0 ? `${Math.round(v * 100)}%` : 'Not covered'));
          servicesKv['Police'](fmtSvc(svc.police));
          servicesKv['Fire'](fmtSvc(svc.fire));
          servicesKv['Health'](fmtSvc(svc.health));
          servicesKv['Education'](fmtSvc(svc.education));
        }
        if (showMaterials && importCost > 0) setText(buyImportsBtn, `Buy imports ($${importCost})`);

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
