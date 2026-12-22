/**
 * Airport tools: City (6x4, the original), Small (4x3, from 1930, small planes only) and Heliport
 * (1x1 helipad, from 1963, helicopters only). Click to build; the footprint preview shows the cost.
 */
import { createPlacementTool } from '../placement.js';
import { airportType } from '../../../simulation/transport/air/airportTypes.js';
import { isTechDrivenAges, getTransportTechRequirement } from '../../../simulation/progression/techTree.js';

/** Footprint size (tiles) of the City airport (kept for existing callers). */

/** Tool ids for the airport types. */
export const AIRPORT_TOOL_TYPE = {
  airport: 'city', smallAirport: 'small', heliport: 'heliport', commuterAirport: 'commuter',
  metroAirport: 'metropolitan', intlAirport: 'international', helidepot: 'helidepot', helistation: 'helistation',
  vertiport: 'vertiport',
};

/**
 * @param {import('../../core/app.js').App} app
 * @param {string} [typeId] airport type ('city' | 'small' | 'heliport')
 * @returns {import('../index.js').Tool}
 */
export function createAirportTool(app, typeId = 'city') {
  const t = airportType(typeId);
  const id = Object.keys(AIRPORT_TOOL_TYPE).find((k) => AIRPORT_TOOL_TYPE[k] === typeId) || 'airport';
  const availTag = () => {
    const state = app?.game?.state;
    if (state && isTechDrivenAges(state)) {
      const req = getTransportTechRequirement(`airport_${typeId}`)
        || getTransportTechRequirement(typeId)
        || getTransportTechRequirement('airport');
      return req ? `, Requires: ${req.name}` : '';
    }
    if (typeId === 'heliport') return ', from 1963';
    return t.introYear ? `, from ${t.introYear}` : '';
  };
  const hintBody = () => {
    const state = app?.game?.state;
    const techAges = !!(state && isTechDrivenAges(state));
    const tag = availTag();
    const hints = {
      city: `Airport (${t.w}×${t.h}${techAges ? tag : ''}): runway E-W, hangar NW, terminal NE. Needs free land (houses are demolished).`,
      small: `Small airport (${t.w}×${t.h}${tag}): short runway, small planes only. Helicopters too.`,
      heliport: `Heliport (1×1${tag}): helicopters only. Planes cannot use it.`,
      commuter: `Commuter airport (${t.w}×${t.h}${tag}): short strip, small planes and helicopters.`,
      metropolitan: `Metropolitan airport (${t.w}×${t.h}${tag}): large airport, all planes and helicopters.`,
      international: `International airport (${t.w}×${t.h}${tag}): largest airport, widest catchment.`,
      helidepot: `Helidepot (${t.w}×${t.h}${tag}): helicopters only, with a hangar.`,
      helistation: `Helistation (${t.w}×${t.h}${tag}): helicopters only, two helipads and a hangar.`,
      vertiport: `eVTOL Vertiport (${t.w}×${t.h}${tag}): autonomous drones, eVTOLs, and helicopters; compact hub with hangar.`,
    };
    return hints[typeId] || `${t.name} (${t.w}×${t.h}${tag}).`;
  };
  let levelGround = false; // L toggles: level the footprint to one height first (levelFootprint.js)
  const tool = createPlacementTool(app, {
    id, label: t.name, catchment: t.catchment,
    hint: () => hintBody() + ` L: level ground ${levelGround ? 'ON' : 'off'}.`,
    key: (e) => { if (e.key === 'l' || e.key === 'L') { levelGround = !levelGround; return true; } return false; },
    command: (g, x, y, opts) => g.buildAirport(x, y, { ...(opts || {}), type: typeId, ...(levelGround ? { levelGround: true } : {}) }),
    footprint: (x, y) => {
      const out = [];
      for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) out.push({ x: x + i, y: y + j });
      return out;
    },
  });
  tool.leave = () => tool.cancel();
  return tool;
}
