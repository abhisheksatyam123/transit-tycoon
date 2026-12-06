/**
 * Worker-pool offload coordinator. The ONLY work given to the pool is the environment
 * (noise/pollution) map, which the game consumes (cityServices cached env map + overlay).
 * Vehicle simulation stays on the main thread (see notes/X3.md for the worker-sim plan).
 */
import { setCachedEnvMap } from './cityServices.js';
import { packEnvInput } from '../workers/simKernels.js';

export function createWorkerOffload() {
  return {
    /**
     * Advance non-blocking background worker batches for the environment (noise/pollution) map.
     */
    step(app, renderer, now, isCacheDueFn) {
      const pool = app && app.simPool;
      const state = app && app.game && app.game.state;
      if (!pool || !state || !state.map) return;
      const cache = app.simCache || (app.simCache = {});

      // 1. Environment map (also active when minimap lens is 'environment')
      const envOverlayOn = Boolean(renderer && renderer.overlay && renderer.overlay.environment);
      const envLensOn = Boolean(app.minimap && app.minimap.lens === 'environment');
      const envInterval = envOverlayOn || envLensOn ? 24 : 48;
      const envRelevant = envOverlayOn || envLensOn || Boolean(state.cityBuildings && state.cityBuildings.length);

      if (cache.env && cache.env.state === state) {
        setCachedEnvMap(state, cache.env.envMap, state.tick);
      }
      if (envRelevant && !cache.envBusy && isCacheDueFn(state.tick, cache.envTick, envInterval)) {
        const targetState = state;
        const targetTick = targetState.tick;
        const tPack = performance.now();
        const packed = packEnvInput(targetState);
        const prepMs = performance.now() - tPack;
        const prev = cache.env;
        if (prev && prev.state === targetState && prev.sig === packed.sig && prev.envMap) {
          setCachedEnvMap(targetState, prev.envMap, targetTick);
          cache.envTick = targetTick;
          pool.noteSkippedBatch(prepMs);
        } else {
          cache.envBusy = true;
          pool.computeEnvironmentPacked(packed, prepMs).then((envMap) => {
            if (envMap) {
              setCachedEnvMap(targetState, envMap, targetTick);
              if (renderer && renderer.overlay) renderer.overlay.envMap = envMap;
              cache.env = { state: targetState, sig: packed.sig, envMap };
            }
            cache.envTick = targetTick;
          }).catch(() => {}).finally(() => { cache.envBusy = false; });
        }
      }
    },
  };
}
