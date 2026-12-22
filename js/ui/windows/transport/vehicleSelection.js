/**
 * Pure "latest user intent wins" vehicle selection for the campaign HUD.
 * Sources: renderer overlay id (follow / vehicle detail open), top-most vehicle window (focus), RTS selection.
 * Numeric id 0 is a valid id; only null/undefined mean "none".
 */
const has = (id) => id !== null && id !== undefined;

/** @returns {{resolve: (i: {overlayId: any, windows: {id:any, z:number}[], rtsSig?: string, exists: (id:any)=>boolean}) => any}} */
export function createVehicleSelectionResolver() {
  let prevOverlay = null;
  let prevTop = null; // 'id@z'
  let prevRts = '';
  let choice = null;
  return {
    resolve({ overlayId, windows, rtsSig = '', exists }) {
      let top = null;
      for (const w of windows) if (!top || w.z >= top.z) top = w;
      const topSig = top ? top.id + '@' + top.z : null;
      if (rtsSig !== prevRts && rtsSig) choice = null; // RTS selection is the newest intent: drop vehicle choice
      else if (has(overlayId) && overlayId !== prevOverlay) choice = overlayId;
      else if (top && topSig !== prevTop) choice = top.id;
      prevOverlay = has(overlayId) ? overlayId : null;
      prevTop = topSig;
      prevRts = rtsSig;
      if (has(choice) && !exists(choice)) choice = null;
      if (!has(choice) && !rtsSig) { // fallback: valid overlay, else top valid window
        if (has(overlayId) && exists(overlayId)) choice = overlayId;
        else if (top && exists(top.id)) choice = top.id;
      }
      return has(choice) ? choice : null;
    },
    reset() { choice = null; prevOverlay = null; prevTop = null; prevRts = ''; },
  };
}
