/** Formation and stance buttons under a unit selection. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { FORMATION_OPTIONS, STANCE_OPTIONS } from '../data.js';
import { isMilitaryUnit } from '../format.js';

export function createFormationStance(ctx) {
  const { rtsController } = ctx;

  function appendFormationAndStanceControls(parent, selectedUnits) {
    const milUnits = selectedUnits.filter((u) => isMilitaryUnit(u));
    if (milUnits.length === 0) return;

    const block = document.createElement('div');
    block.className = 'civ-stance-block';

    const activeFormation = rtsController?.activeFormation || 'line';
    const fRow = document.createElement('div');
    fRow.className = 'civ-stance-row';
    const fLbl = document.createElement('span');
    fLbl.className = 'civ-stance-label';
    fLbl.textContent = 'Formation';
    fRow.appendChild(fLbl);
    for (let i = 0; i < FORMATION_OPTIONS.length; i++) {
      const opt = FORMATION_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.formation = opt.id;
      b.classList.toggle('active', activeFormation === opt.id);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        rtsController?.setFormation?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civSetFormation', { unitIds, formation: opt.id });
        } else if (typeof ctx.game?.civSetFormation === 'function') {
          ctx.game.civSetFormation(unitIds, opt.id);
        }
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      });
      fRow.appendChild(b);
    }

    const activeStance = milUnits[0]?.stance || 'aggressive';
    const sRow = document.createElement('div');
    sRow.className = 'civ-stance-row';
    const sLbl = document.createElement('span');
    sLbl.className = 'civ-stance-label';
    sLbl.textContent = 'Stance';
    sRow.appendChild(sLbl);
    for (let i = 0; i < STANCE_OPTIONS.length; i++) {
      const opt = STANCE_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.stance = opt.id;
      b.classList.toggle('active', activeStance === opt.id);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        rtsController?.setSelectedStance?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civSetStance', { unitIds, stance: opt.id });
        } else if (typeof ctx.game?.civSetStance === 'function') {
          ctx.game.civSetStance(unitIds, opt.id);
        }
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      });
      sRow.appendChild(b);
    }

    block.append(fRow, sRow);
    parent.appendChild(block);
  }

  return appendFormationAndStanceControls;
}
