/**
 * Pure deterministic Competitive Multiplayer Victory & Standings engine.
 * Pure simulation module — zero DOM, zero Math.random, zero UI/renderer imports.
 *
 * `state.mpVictory` is initialized ONLY when `initMpVictory` is called (never allocated
 * in Classic Mode so baseline world-hashes remain byte-identical).
 */
import { TECH_AGES } from '../../config/progression/techTree.js';
import { getCurrentTechAge } from '../progression/techTree.js';
import { calculateCompanyValue } from './company.js';
import { formatMoney } from './currency.js';

export const VICTORY_MODES = Object.freeze(['sandbox', 'age5', 'age6', 'net_worth']);

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const MIN_VICTORY_TARGET = 100_000;
const MAX_VICTORY_TARGET = 1_000_000_000;
const DEFAULT_VICTORY_TARGET = 5_000_000;

/**
 * Initialize multiplayer victory tracking on `state`.
 * Never called in Classic Mode.
 *
 * @param {object} state
 * @param {{ mode?: 'sandbox'|'age5'|'net_worth', target?: number }} [opts]
 * @returns {{ mode: string, target: number, winner: object|null }}
 */
export function initMpVictory(state, { mode = 'sandbox', target = DEFAULT_VICTORY_TARGET } = {}) {
  const safeMode = VICTORY_MODES.includes(mode) ? mode : 'sandbox';
  const safeTarget = Number.isFinite(target)
    ? Math.max(MIN_VICTORY_TARGET, Math.min(MAX_VICTORY_TARGET, Math.trunc(target)))
    : DEFAULT_VICTORY_TARGET;
  state.mpVictory = {
    mode: safeMode,
    target: safeTarget,
    winner: null,
  };
  return state.mpVictory;
}

/**
 * Compute current net worth (company value) for a company (`null` = Host, rival id = rival).
 * Respects `state._hostCompany` when called inside `withCompanyContext`.
 *
 * @param {object} state
 * @param {number|null|undefined} [companyId=null]
 * @returns {number}
 */
export function companyValue(state, companyId = null) {
  if (!state) return 0;
  const cid = companyId ?? null;
  const c = cid === null
    ? (state._hostCompany || state.company)
    : (state.rivals || []).find((r) => r && r.id === cid);
  if (!c) return 0;
  const vehicles = Array.isArray(state.vehicles)
    ? state.vehicles.filter((v) => v && (v.ownerId ?? null) === cid)
    : [];
  const safeCompany = typeof c.loan === 'number'
    ? c
    : { ...c, money: typeof c.money === 'number' ? c.money : 0, loan: 0 };
  const res = calculateCompanyValue(safeCompany, vehicles);
  return Math.max(0, res.companyValue || 0);
}

/** Collect Host + all human-controlled rival companies (`r.isHuman === true`). */
function collectHumanCompanies(state) {
  const out = [];
  const host = state && (state._hostCompany || state.company);
  if (host && !host.bankrupt) {
    out.push({
      companyId: null,
      name: host.name || 'Host',
      colour: host.colour || '#2b7fd9',
    });
  }
  const rivals = state && Array.isArray(state.rivals) ? state.rivals : [];
  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    if (r && r.isHuman && !r.bankrupt) {
      out.push({
        companyId: r.id,
        name: r.name || `Player ${i + 2}`,
        colour: r.colour || '#d9482b',
      });
    }
  }
  return out;
}

/**
 * Compute ranked standings for all human companies (Host + all `r.isHuman` rivals).
 * Sorted descending by `ageIndex` then `netWorth` when `mode === 'age5'`,
 * or by `netWorth` descending otherwise, with 1-based `rank`.
 *
 * @param {object} state
 * @returns {Array<{companyId:number|null,name:string,colour:string,ageIndex:number,ageRoman:string,ageName:string,netWorth:number,progress:number,isWinner:boolean,rank:number}>}
 */
export function getMpStandings(state) {
  if (!state) return [];
  const cfg = state.mpVictory || null;
  const mode = cfg && VICTORY_MODES.includes(cfg.mode) ? cfg.mode : 'sandbox';
  const target = cfg && Number.isFinite(cfg.target) && cfg.target > 0 ? cfg.target : DEFAULT_VICTORY_TARGET;
  const winner = cfg ? cfg.winner : null;

  const entries = collectHumanCompanies(state).map((h) => {
    const age = getCurrentTechAge(state, h.companyId);
    const ageIndex = age && typeof age.index === 'number' ? age.index : 0;
    const ageRoman = (age && age.roman) || 'I';
    const ageName = (age && age.name) || 'Age I: Steam & Foundations';
    const netWorth = companyValue(state, h.companyId);
    let progress = 0;
    if (mode === 'age5') {
      progress = clamp01(ageIndex / 4);
    } else if (mode === 'age6') {
      progress = clamp01(ageIndex / 5);
    } else if (mode === 'net_worth') {
      progress = clamp01(netWorth / target);
    } else {
      progress = clamp01(ageIndex / Math.max(1, TECH_AGES.length - 1));
    }
    const isWinner = Boolean(winner && (winner.companyId ?? null) === (h.companyId ?? null));
    return {
      companyId: h.companyId,
      name: h.name,
      colour: h.colour,
      ageIndex,
      ageRoman,
      ageName,
      netWorth,
      progress,
      isWinner,
      rank: 1,
    };
  });

  entries.sort((a, b) => {
    if (mode === 'age5' || mode === 'age6') {
      if (b.ageIndex !== a.ageIndex) return b.ageIndex - a.ageIndex;
      if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
    } else {
      if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
      if (b.ageIndex !== a.ageIndex) return b.ageIndex - a.ageIndex;
    }
    const aid = a.companyId === null ? -1 : a.companyId;
    const bid = b.companyId === null ? -1 : b.companyId;
    return aid - bid;
  });

  for (let i = 0; i < entries.length; i++) {
    entries[i].rank = i + 1;
  }
  return entries;
}

/**
 * Evaluate multiplayer victory conditions across all human companies.
 * Returns the newly crowned winner object on win, or `null` if no winner yet (or already won / sandbox).
 *
 * @param {object} state
 * @returns {{companyId:number|null,name:string,colour:string,tick:number,mode:string,reason:string}|null}
 */
export function evaluateMpVictory(state) {
  if (!state || !state.mpVictory || state.mpVictory.winner || state.mpVictory.mode === 'sandbox') {
    return null;
  }
  const { mode, target } = state.mpVictory;
  const humans = collectHumanCompanies(state);
  const currencyCode = (state.settings && state.settings.currency) || state.currency || 'DEFAULT';
  const contenders = [];

  for (let i = 0; i < humans.length; i++) {
    const h = humans[i];
    if (mode === 'age5') {
      const age = getCurrentTechAge(state, h.companyId);
      if (age && age.index >= 4) {
        contenders.push({
          h,
          ageIndex: age.index,
          netWorth: companyValue(state, h.companyId),
          reason: `Reached ${age.name}`,
        });
      }
    } else if (mode === 'age6') {
      const age = getCurrentTechAge(state, h.companyId);
      if (age && age.index >= 5) {
        contenders.push({
          h,
          ageIndex: age.index,
          netWorth: companyValue(state, h.companyId),
          reason: age.name && age.name.includes('Age VI')
            ? `Reached ${age.name}`
            : 'Reached Age VI: AI & Robotics Age',
        });
      }
    } else if (mode === 'net_worth') {
      const nw = companyValue(state, h.companyId);
      if (nw >= target) {
        contenders.push({
          h,
          ageIndex: 0,
          netWorth: nw,
          reason: `Reached net worth target (${formatMoney(target, currencyCode)})`,
        });
      }
    }
  }
  if (!contenders.length) return null;
  contenders.sort((a, b) => {
    if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
    if (b.ageIndex !== a.ageIndex) return b.ageIndex - a.ageIndex;
    const aid = a.h.companyId === null ? -1 : a.h.companyId;
    const bid = b.h.companyId === null ? -1 : b.h.companyId;
    return aid - bid;
  });
  const best = contenders[0];
  const winner = {
    companyId: best.h.companyId,
    name: best.h.name,
    colour: best.h.colour,
    tick: state.tick || 0,
    mode,
    reason: best.reason,
  };
  state.mpVictory.winner = winner;
  return winner;
}
