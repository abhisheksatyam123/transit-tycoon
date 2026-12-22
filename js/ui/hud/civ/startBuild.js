/** startBuild(typeId): arm or disarm building placement, as the build grid and main.js call it. */

import { playCivSfx } from '../../../audio/civSfx.js';
import { BUILDING_BY_ID, ERA_BY_ID } from './data.js';
import { canAfford } from './format.js';

export function createStartBuild(ctx) {
  function canStartBuildDef(b) {
    if (!b) return false;
    const state = ctx.game?.state;
    if (!state?.settings?.civRtsMode) return false;
    const faction = ctx.getPlayerFaction();
    if (!faction) return false;
    const eraIdx = Number(faction.eraIndex) || 0;
    const reqEraIdx = typeof b.eraIndex === 'number' ? b.eraIndex : (ERA_BY_ID[b.eraId]?.index ?? 0);
    if (eraIdx < reqEraIdx) return false;
    const reqTech = b.techReq ?? b.requiresTech ?? b.requiredTech ?? null;
    if (reqTech) {
      const unlocked = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : [];
      if (!unlocked.includes(reqTech)) return false;
    }
    if (!canAfford(faction.stockpile || {}, b.cost)) return false;
    return true;
  }

  function startBuild(typeId) {
    if (typeof typeId !== 'string' || !typeId) return false;
    const b = ctx.buildingLookup?.[typeId] || BUILDING_BY_ID[typeId] || null;
    if (!b) return false;
    const state = ctx.game?.state;
    if (!state?.settings?.civRtsMode) return false;
    const curPending = ctx.rtsController?.getSelection?.()?.pendingBuildTypeId;
    const nextPending = curPending === b.id ? null : b.id;
    if (nextPending !== null && !canStartBuildDef(b)) return false;
    ctx.splineBuildTool?.disarm?.();
    ctx.onToolClear?.();
    ctx.rtsController?.setPendingBuild?.(nextPending);
    ctx.onToolbarRefresh?.();
    playCivSfx('select');
    ctx.refresh();
    return true;
  }

  return startBuild;
}
