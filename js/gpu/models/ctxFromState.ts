/** Live adapter: builds the ObjCtx from game state + renderer globals (browser only; objectMesh itself stays pure). */
import { getSeason } from '../../renderer/svg/infrastructure/groundSvg.js';
import { arcticState } from '../../renderer/pack/arctic.js';
import { tropicState } from '../../renderer/pack/tropic.js';
import { toylandState } from '../../renderer/pack/toyland.js';
import { depositRevealEra } from '../../renderer/layers/depositsOverlay.js';
import { CHUNK } from '../types.js';
import type { ObjCtx } from './context.js';

let lastKey = '', lastCtx: ObjCtx | null = null, lastState: any = null;
export function makeObjCtx(state: any): ObjCtx | null {
  if (!state) return null;
  const season = getSeason?.() || 'summer';
  const climate = toylandState.on ? 'toyland' : arcticState.on ? 'arctic' : tropicState.on ? 'tropic' : 'temperate';
  const era = depositRevealEra(state);
  const nb: any[] = state.nationBuildings || [], ns: any[] = state.nationConstructionSites || [], inds: any[] = state.industries || [];
  const key = season + '|' + climate + '|' + era + '|' + nb.length + '|' + ns.length + '|' + (state.nationVersion | 0) + '|' + inds.length + '|' + (ns.reduce((a, s) => a + ((s.progress || 0) * 100 | 0), 0));
  if (lastCtx && key === lastKey && state === lastState) return lastCtx;
  const byId = new Map<number, any>(); for (const i of inds) byId.set(i.id, i);
  const buckets = new Map<number, any[]>();
  const add = (e: any, site: boolean): void => { if (typeof e.x !== 'number') return; const k = Math.floor(e.y / CHUNK) * 4096 + Math.floor(e.x / CHUNK); let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(site ? { ...e, isSite: true } : e); };
  for (const e of nb) add(e, false); for (const e of ns) add(e, true);
  let h = 0; for (let i = 0; i < key.length; i++) h = (Math.imul(h, 31) + key.charCodeAt(i)) | 0;
  lastCtx = { industry: (id) => byId.get(id), nationIn: (cx, cy) => buckets.get(cy * 4096 + cx) || [], season, climate, eraIndex: era, key: h };
  lastKey = key; lastState = state;
  return lastCtx;
}
