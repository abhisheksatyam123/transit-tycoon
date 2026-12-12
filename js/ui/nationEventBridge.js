/**
 * Nation Mode bridge: hit-testing Nation buildings/construction sites and
 * dispatching Nation Mode audio/toast notifications from transient state queues.
 */
import { play } from '../audio/sfx.js';
import {
  playEraAdvanceFanfare,
  playResearchCompleteChime,
  playNationConstructionSfx,
} from '../audio/nationSfx.js';
import { NATION_ERA_BY_ID, NATION_TECH_BY_ID } from '../config/nationEras.js';
import { getCurrentNationEra } from '../simulation/nationProgress.js';
import * as nationConstruction from '../simulation/nationConstruction.js';

/**
 * Hit-test Nation buildings and construction sites covering tile `(x, y)`.
 * @param {any} state
 * @param {number} x
 * @param {number} y
 * @returns {{kind:'building'|'site', item:any, def:any}|null}
 */
export function findNationStructureAt(state, x, y) {
  if (!state) return null;
  const checkList = (list, kind) => {
    if (!Array.isArray(list)) return null;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item) continue;
      const def = nationConstruction.NATION_BUILDING_BY_ID?.[item.buildingId] || null;
      const fp = Array.isArray(item.footprint)
        ? item.footprint
        : (Array.isArray(def?.footprint) ? def.footprint : [1, 1]);
      const fw = Math.max(1, fp[0] | 0);
      const fh = Math.max(1, fp[1] | 0);
      if (x >= item.x && x < item.x + fw && y >= item.y && y < item.y + fh) {
        return { kind, item, def };
      }
    }
    return null;
  };
  return checkList(state.nationBuildings, 'building')
    || checkList(state.nationConstructionSites, 'site');
}

/**
 * Play Nation Mode era fanfare, research chime, construction foley, and toasts for
 * `_lastNationResearchEvent` and any queued entries in `state._nationEvents`.
 * @param {any} app
 */
export function checkNationAudioEvents(app) {
  const state = app.game?.state;
  if (!state) return;

  const ev = state._lastNationResearchEvent;
  if (ev && typeof ev.tick === 'number' && ev.tick !== app._lastPlayedNationEventTick) {
    app._lastPlayedNationEventTick = ev.tick;
    if (ev.newEra) {
      const eraIdx = typeof ev.newEra === 'object'
        ? (ev.newEra.index ?? 1)
        : (NATION_ERA_BY_ID[ev.newEra]?.index ?? 1);
      const eraName = typeof ev.newEra === 'object'
        ? (ev.newEra.name || ev.newEra.id || 'New Era')
        : (NATION_ERA_BY_ID[ev.newEra]?.name || ev.newEra);
      playEraAdvanceFanfare(eraIdx);
      app.toast(`Era Advanced: ${eraName}!`, 'good', false, 6000);
    } else if (ev.unlockedTech) {
      playResearchCompleteChime();
      const techName = ev.unlockedTech.name || NATION_TECH_BY_ID[ev.unlockedTech.id]?.name || ev.unlockedTech.id || 'Technology';
      app.toast(`Research complete: ${techName}`, 'good', false, 5000);
    }
  }

  if (!Array.isArray(state._nationEvents) || state._nationEvents.length === 0) return;
  const queued = state._nationEvents.splice(0, state._nationEvents.length);
  for (let i = 0; i < queued.length; i++) {
    const item = queued[i];
    if (!item || typeof item !== 'object') continue;
    const type = item.type || item.kind || '';

    if (type === 'construction_completed' && Array.isArray(item.buildings)) {
      const fallbackEraId = item.eraId || getCurrentNationEra(state)?.id || 'stone';
      let playedSfx = false;
      for (let j = 0; j < item.buildings.length; j++) {
        const b = item.buildings[j];
        if (!b || typeof b !== 'object') continue;
        const def = b.buildingId ? nationConstruction.NATION_BUILDING_BY_ID?.[b.buildingId] : null;
        const name = b.name || b.buildingName || def?.name || b.buildingId || 'Building';
        const eraId = b.eraId || def?.eraId || fallbackEraId;
        if (!playedSfx) {
          const spatial = typeof b.x === 'number' && typeof b.y === 'number' ? { x: b.x, y: b.y, minGain: 0.35 } : null;
          playNationConstructionSfx(eraId, null, spatial);
          playedSfx = true;
        }
        app.toast(`Completed ${name}`, 'good', false, 5000, { groupKey: 'nation:construction' });
      }
    } else if (type === 'building_completed' || type === 'construction_complete' || type === 'construction_completed' || type === 'buildingComplete') {
      const def = item.buildingId ? nationConstruction.NATION_BUILDING_BY_ID?.[item.buildingId] : null;
      const name = item.name || item.buildingName || def?.name || item.buildingId || 'Building';
      const eraId = item.eraId || def?.eraId || getCurrentNationEra(state)?.id || 'stone';
      const spatial = typeof item.x === 'number' && typeof item.y === 'number' ? { x: item.x, y: item.y, minGain: 0.35 } : null;
      playNationConstructionSfx(eraId, null, spatial);
      app.toast(item.message || `Completed ${name}`, 'good', false, 5000, { groupKey: 'nation:construction' });
    } else if (type === 'power_brownout' || type === 'brownout' || type === 'power_restored' || type === 'power_grid') {
      const isBrownout =
        type === 'power_brownout' ||
        type === 'brownout' ||
        item.brownout === true ||
        (typeof item.ratio === 'number' && item.ratio < 1);
      if (isBrownout) {
        play('error');
        const pct = typeof item.ratio === 'number' ? Math.round(item.ratio * 100) : null;
        app.toast(
          item.message || (pct != null ? `Power brownout: grid at ${pct}% capacity` : 'Power brownout: demand exceeds generation'),
          'error',
          false,
          6000,
        );
      } else {
        app.toast(item.message || 'Power grid restored to full capacity', 'good', false, 4500);
      }
    } else if (type === 'milestones_unlocked' && Array.isArray(item.milestones)) {
      let playedChime = false;
      for (let j = 0; j < item.milestones.length; j++) {
        const m = item.milestones[j];
        if (!m || typeof m !== 'object') continue;
        const title = m.title || m.name || m.id || 'Milestone';
        const rp = typeof m.rpBonus === 'number' && m.rpBonus > 0 ? ` (+${m.rpBonus} RP)` : '';
        if (!playedChime) {
          playResearchCompleteChime();
          playedChime = true;
        }
        app.toast(`Milestone: ${title}${rp}`, 'good', false, 5500, { groupKey: 'nation:milestone' });
      }
    } else if (type === 'chronicle_milestone' || type === 'chronicle' || type === 'milestone' || type === 'milestones_unlocked') {
      const title = item.title || item.name || item.id || 'Chronicle Milestone';
      const rp = typeof item.rpBonus === 'number' && item.rpBonus > 0 ? ` (+${item.rpBonus} RP)` : '';
      playResearchCompleteChime();
      app.toast(item.message || `Milestone: ${title}${rp}`, 'good', false, 5500, { groupKey: 'nation:milestone' });
    } else if (type === 'era_advance' || type === 'era_advanced') {
      const eraIdx = typeof item.eraIndex === 'number'
        ? item.eraIndex
        : (NATION_ERA_BY_ID[item.eraId]?.index ?? 1);
      const eraName = item.eraName || item.name || NATION_ERA_BY_ID[item.eraId]?.name || item.eraId || 'New Era';
      playEraAdvanceFanfare(eraIdx);
      app.toast(item.message || `Era Advanced: ${eraName}!`, 'good', false, 6000);
    } else if (type === 'tech_unlocked' || type === 'research_complete') {
      const techName = item.techName || item.name || NATION_TECH_BY_ID[item.techId]?.name || item.techId || 'Technology';
      playResearchCompleteChime();
      app.toast(item.message || `Research complete: ${techName}`, 'good', false, 5000);
    } else if (item.message) {
      app.toast(item.message, item.severity === 'error' ? 'error' : item.severity === 'good' ? 'good' : 'info', false, 5000);
    }
  }
}
