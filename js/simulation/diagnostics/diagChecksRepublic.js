/**
 * Republic root-cause diagnostic checks (pure, deterministic, read-only; zero DOM, zero Math.random).
 * Scans Republic utility, storage, workforce, construction, customs, research, heating, and waste
 * bottlenecks and emits typed, click-to-focus issues with `(x, y)` and `buildingId`.
 *
 * Strictly a no-op when `state.cityBuildings` is empty and Republic settings are off so classic
 * mode produces 0 extra issues.
 */
import { mkIssue } from './diagIssue.js';
import { powerGridEnabled, powerRatio } from '../city/utilities/powerGrid.js';
import { waterEnabled, waterRatio } from '../city/utilities/waterNetwork.js';
import { workforceEnabled, staffingRatio } from '../industry/workforce.js';
import { physicalResourcesEnabled } from '../industry/supplyChain.js';
import { materialConstructionEnabled } from '../city/constructionSites.js';
import { customsEnabled, customsStatus } from '../company/customs.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { POWER_BUILDING_BY_ID, WATER_BUILDING_BY_ID } from '../../config/industry/supplyBuildings.js';
import { CUSTOMS_BUILDING_BY_ID } from '../../config/city/customsBuildings.js';
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';

const RESEARCH_BUILDING_IDS = new Set(['research_lab', 'tech_campus', 'university']);
const WASTE_BUILDING_IDS = new Set([
  'landfill',
  'waste_transfer',
  'waste_transfer_station',
  'incinerator',
  'waste_incinerator',
  'recycling_plant',
  'recycling_center',
]);

function mkRepublicIssue(id, severity, message, extra = {}) {
  const issue = mkIssue(id, severity, 'republic', message, extra);
  if (extra.buildingId !== undefined) issue.buildingId = extra.buildingId;
  return issue;
}

function buildingCoords(b) {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.originX === 'number' && typeof b.originY === 'number') {
    return { x: b.originX, y: b.originY };
  }
  if (typeof b.x === 'number' && typeof b.y === 'number') {
    return { x: b.x, y: b.y };
  }
  if (Array.isArray(b.tiles) && b.tiles.length > 0) {
    const t0 = b.tiles[0];
    if (t0 && typeof t0.x === 'number' && typeof t0.y === 'number') {
      return { x: t0.x, y: t0.y };
    }
  }
  return null;
}

function isCompletedBuilding(b) {
  if (!b || typeof b !== 'object') return false;
  if (typeof b.stage === 'number') return b.stage >= 3;
  if (typeof b.completed === 'boolean') return b.completed;
  return true;
}

function buildingLabel(b) {
  const spec = b && b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
  return (b && b.name) || (spec && spec.name) || (b && b.buildingId) || `Building #${b && b.id}`;
}

function buildingJobsCount(b) {
  const spec = b && b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
  if (typeof b?.jobs === 'number') return b.jobs;
  return Number(spec?.jobs) || 0;
}

function isPoweredWorkplace(state, b) {
  if (!b || !isCompletedBuilding(b)) return false;
  if (POWER_BUILDING_BY_ID[b.buildingId]) return false;
  if (typeof b.powerRatio === 'number') return true;
  const pg = state && state.powerGrid && state.powerGrid.byBuilding;
  if (pg && Object.prototype.hasOwnProperty.call(pg, b.id)) return true;
  if (RESEARCH_BUILDING_IDS.has(b.buildingId)) return true;
  const recipe = BUILDING_RECIPES[b.buildingId];
  if (recipe) return true;
  return buildingJobsCount(b) > 0;
}

function isCustomsBuilding(b) {
  if (!b || !b.buildingId) return false;
  return !!CUSTOMS_BUILDING_BY_ID[b.buildingId] ||
    b.buildingId === 'customs_house' ||
    b.buildingId === 'border_customs_house' ||
    b.buildingId === 'customs_office';
}

function isResidentialBuilding(b) {
  if (!b || !isCompletedBuilding(b)) return false;
  if (b.category === 'residential') return true;
  const spec = b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
  return !!(spec && spec.category === 'residential');
}

function isWasteBuilding(b) {
  if (!b || !isCompletedBuilding(b)) return false;
  return WASTE_BUILDING_IDS.has(b.buildingId);
}

/**
 * Pure read-only Republic root-cause bottleneck detector.
 * Returns `[]` when `state.cityBuildings` is empty and Republic settings are all off.
 *
 * @param {object} state game state
 * @returns {Array<{id:string,severity:'error'|'warn'|'info',category:string,message:string,x?:number,y?:number,buildingId?:number}>}
 */
export function checkRepublicBottlenecks(state) {
  if (!state || typeof state !== 'object') return [];

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const usePower = powerGridEnabled(state);
  const useWater = waterEnabled(state);
  const useWorkforce = workforceEnabled(state);
  const usePhysical = physicalResourcesEnabled(state);
  const useConstruction = materialConstructionEnabled(state);
  const useCustoms = customsEnabled(state);

  const cn = state.citizenNeeds && typeof state.citizenNeeds === 'object' ? state.citizenNeeds : null;
  const hasHeatingCold = !!(cn && cn.winter && typeof cn.heatingRatio === 'number' && cn.heatingRatio < 1);
  const wn = state.wasteNetwork && typeof state.wasteNetwork === 'object' ? state.wasteNetwork : null;
  const hasWasteOverflow = !!(wn && (wn.overflow === true || (typeof wn.wasteRatio === 'number' && wn.wasteRatio < 1)));

  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  const hasFieldPatch = vehicles.some((v) => v && v.lastRepairFieldPatch === true);

  const anyRepublicSetting = usePower || useWater || useWorkforce || usePhysical || useConstruction || useCustoms ||
    hasHeatingCold || hasWasteOverflow || hasFieldPatch;
  if (buildings.length === 0 && !anyRepublicSetting) return [];

  const issues = [];
  const byId = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.id != null) byId.set(b.id, b);
  }

  const sewageReportedBuildings = new Set();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const coords = buildingCoords(b);
    const extra = { ...(coords || {}), ...(b.id != null ? { buildingId: b.id } : {}) };
    const label = buildingLabel(b);
    const completed = isCompletedBuilding(b);

    // 1. Stalled construction site
    const stallReason = (b.site && typeof b.site.stallReason === 'string' && b.site.stallReason.trim())
      ? b.site.stallReason.trim()
      : (typeof b.stallReason === 'string' && b.stallReason.trim() ? b.stallReason.trim() : null);
    if (stallReason) {
      issues.push(mkRepublicIssue(
        `republic-site-stalled:${b.id}`,
        'warn',
        `${label} construction stalled (${stallReason})`,
        extra,
      ));
    }

    if (!completed) continue;

    // 2. Power blackout on powered workplace / mine / lab
    if (isPoweredWorkplace(state, b)) {
      const pRatio = typeof b.powerRatio === 'number'
        ? b.powerRatio
        : (usePower ? powerRatio(state, b.id) : 1);
      if (pRatio === 0) {
        issues.push(mkRepublicIssue(
          `republic-blackout:${b.id}`,
          'error',
          `${label} has no power (blackout)`,
          extra,
        ));
      }
    }

    // 3. Water dry on completed consumer
    const hasWaterProp = typeof b.waterRatio === 'number';
    const inWaterGrid = !!(state.waterNetwork && state.waterNetwork.byBuilding &&
      Object.prototype.hasOwnProperty.call(state.waterNetwork.byBuilding, b.id));
    if (hasWaterProp || (useWater && inWaterGrid)) {
      const wRatio = hasWaterProp ? b.waterRatio : waterRatio(state, b.id);
      if (wRatio === 0) {
        issues.push(mkRepublicIssue(
          `republic-water-dry:${b.id}`,
          'warn',
          `${label} has no water supply`,
          extra,
        ));
      }
    }

    // 4. Direct building-level sewageRatio < 1 (when present)
    if (typeof b.sewageRatio === 'number' && b.sewageRatio < 1) {
      sewageReportedBuildings.add(b.id);
      issues.push(mkRepublicIssue(
        `republic-sewage-overflow:${b.id}`,
        'error',
        `${label} sewage overflow (${Math.round(b.sewageRatio * 100)}% treatment capacity)`,
        extra,
      ));
    }

    // 5. Storage full backpressure
    if (b.bottleneck === 'storage_full') {
      issues.push(mkRepublicIssue(
        `republic-storage-full:${b.id}`,
        'warn',
        `${label} output storage is full (production backed up)`,
        extra,
      ));
    }

    // 6. Active workplace with 0 commuters / staffingRatio === 0
    const jobs = buildingJobsCount(b);
    if (jobs > 0) {
      const hasStaffProp = typeof b.staffingRatio === 'number';
      const sRatio = hasStaffProp
        ? b.staffingRatio
        : (useWorkforce ? staffingRatio(state, b.id) : 1);
      if (sRatio === 0) {
        issues.push(mkRepublicIssue(
          `republic-no-commuters:${b.id}`,
          'warn',
          `${label} has no commuters (0/${jobs} staffed)`,
          extra,
        ));
      }
    }
  }

  // 7. Network-level sewage overflow (waterNetwork.networks[k].sewageRatio < 1)
  const waterNets = state.waterNetwork && Array.isArray(state.waterNetwork.networks)
    ? state.waterNetwork.networks
    : [];
  for (let i = 0; i < waterNets.length; i++) {
    const net = waterNets[i];
    if (!net || typeof net.sewageRatio !== 'number' || !(net.sewageRatio < 1)) continue;
    let rep = null;
    if (Array.isArray(net.nodes)) {
      for (let j = 0; j < net.nodes.length; j++) {
        const cand = byId.get(net.nodes[j]);
        if (cand) {
          rep = cand;
          if (WATER_BUILDING_BY_ID[cand.buildingId]?.waterNode === 'plant') break;
        }
      }
    }
    if (rep && sewageReportedBuildings.has(rep.id)) continue;
    const coords = rep ? buildingCoords(rep) : null;
    const extra = { ...(coords || {}), ...(rep && rep.id != null ? { buildingId: rep.id } : {}) };
    const idSuffix = rep && rep.id != null ? rep.id : `net-${net.id ?? i}`;
    issues.push(mkRepublicIssue(
      `republic-sewage-overflow:${idSuffix}`,
      'error',
      `Water network #${net.id ?? i} sewage overflow (${Math.round(net.sewageRatio * 100)}% treatment capacity)`,
      extra,
    ));
  }

  // 8. Customs bay congestion
  if (useCustoms) {
    const cs = customsStatus(state);
    const bay = cs && (cs.bay || cs.customsQueue);
    if (bay && Number(bay.capacity) > 0 && Number(bay.remainingUnits) === 0) {
      const house = buildings.find((b) => isCustomsBuilding(b) && isCompletedBuilding(b)) || null;
      const coords = house ? buildingCoords(house) : null;
      const extra = { ...(coords || {}), ...(house && house.id != null ? { buildingId: house.id } : {}) };
      issues.push(mkRepublicIssue(
        house && house.id != null ? `republic-customs-congested:${house.id}` : 'republic-customs-congested',
        'warn',
        `Customs border bay congested (${bay.usedUnits}/${bay.capacity} units used this cycle)`,
        extra,
      ));
    }
  }

  // 9. Research paused
  const pauseReason = state.research && typeof state.research.pauseReason === 'string'
    ? state.research.pauseReason.trim()
    : '';
  if (pauseReason) {
    const lab = buildings.find((b) => b && RESEARCH_BUILDING_IDS.has(b.buildingId) && isCompletedBuilding(b)) || null;
    const coords = lab ? buildingCoords(lab) : null;
    const extra = { ...(coords || {}), ...(lab && lab.id != null ? { buildingId: lab.id } : {}) };
    issues.push(mkRepublicIssue(
      lab && lab.id != null ? `republic-research-paused:${lab.id}` : 'republic-research-paused',
      'warn',
      `Research paused: ${pauseReason}`,
      extra,
    ));
  }

  // 10. Winter heating deficit
  if (hasHeatingCold) {
    const home =
      buildings.find((b) => isResidentialBuilding(b) && typeof b.heatingRatio === 'number' && b.heatingRatio < 1) ||
      buildings.find((b) => isResidentialBuilding(b)) ||
      null;
    const coords = home ? buildingCoords(home) : null;
    const extra = { ...(coords || {}), ...(home && home.id != null ? { buildingId: home.id } : {}) };
    const ratio = cn.heatingRatio;
    const severity = ratio <= 0 ? 'error' : 'warn';
    const pct = Math.round(Math.max(0, ratio) * 100);
    issues.push(mkRepublicIssue(
      home && home.id != null ? `republic-heating-cold:${home.id}` : 'republic-heating-cold',
      severity,
      home
        ? `${buildingLabel(home)} is unheated in winter (${pct}% heating coverage)`
        : `Winter heating deficit (${pct}% heating coverage)`,
      extra,
    ));
  }

  // 11. Waste network overflow
  if (hasWasteOverflow) {
    const wasteFacility =
      buildings.find((b) => b && isCompletedBuilding(b) && b.wasteOverflow === true) ||
      buildings.find((b) => isWasteBuilding(b)) ||
      null;
    const coords = wasteFacility ? buildingCoords(wasteFacility) : null;
    const extra = { ...(coords || {}), ...(wasteFacility && wasteFacility.id != null ? { buildingId: wasteFacility.id } : {}) };
    const ratio = typeof wn.wasteRatio === 'number' ? wn.wasteRatio : 0;
    const pct = Math.round(Math.max(0, ratio) * 100);
    issues.push(mkRepublicIssue(
      wasteFacility && wasteFacility.id != null ? `republic-waste-overflow:${wasteFacility.id}` : 'republic-waste-overflow',
      'warn',
      `Waste network overflow (${pct}% collection capacity)`,
      extra,
    ));
  }

  // 12. Vehicles running on 25% emergency field-patch (missing stocked Repair Workshop near depot)
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.lastRepairFieldPatch !== true) continue;
    const vx = typeof v.tx === 'number' ? v.tx : (typeof v.x === 'number' ? Math.round(v.x) : undefined);
    const vy = typeof v.ty === 'number' ? v.ty : (typeof v.y === 'number' ? Math.round(v.y) : undefined);
    const extra = {};
    if (vx !== undefined && vy !== undefined) {
      extra.x = vx;
      extra.y = vy;
    }
    if (v.id != null) extra.vehicleId = v.id;
    const vLabel = v.name || `Vehicle #${v.id ?? i}`;
    issues.push(mkRepublicIssue(
      `republic-field-patch:${v.id ?? i}`,
      'warn',
      `${vLabel} received only a 25% emergency field-patch (build or stock a Repair Workshop near its depot)`,
      extra,
    ));
  }

  return issues;
}
