/** Selection body while a building is being placed. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { makeCampaignCommandButton } from '../commandButton.js';
import { BUILDING_BY_ID } from '../data.js';
import { appendCostChips, appendIllustratedBuildingIcon } from '../icons.js';

export function renderPlacement(ctx, view) {
  const { rtsController, splineBuildTool, onToolClear, onToolbarRefresh } = ctx;
  const {
    selBody,
    restoreScroll,
    sel,
    stockpile,
    eraIdx,
    isCampaignSel,
  } = view;

    const bDef = ctx.buildingLookup?.[sel.pendingBuildTypeId] || BUILDING_BY_ID[sel.pendingBuildTypeId];
    if (!isCampaignSel) {
      const msg = document.createElement('div');
      msg.className = 'civ-sel-summary';
      msg.textContent = `Placing: ${bDef ? bDef.name : sel.pendingBuildTypeId}`;
      const hint = document.createElement('div');
      hint.className = 'civ-sel-hint';
      hint.textContent = 'Left-click on land to place (Shift+click to keep placing, Right-click or Esc to cancel).';
      selBody.append(msg, hint);
      restoreScroll();
      return;
    }

    const card = document.createElement('div');
    card.className = 'campaign-place-card';

    const thumb = document.createElement('div');
    thumb.className = 'campaign-place-thumb';
    appendIllustratedBuildingIcon(thumb, sel.pendingBuildTypeId, bDef, eraIdx);

    const info = document.createElement('div');
    info.className = 'campaign-place-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'campaign-place-title-row';
    const titleEl = document.createElement('div');
    titleEl.className = 'campaign-sel-title';
    titleEl.textContent = `Placing: ${bDef ? bDef.name : sel.pendingBuildTypeId}`;
    titleRow.appendChild(titleEl);

    if (bDef?.footprint?.w && bDef?.footprint?.h) {
      const fpBadge = document.createElement('span');
      fpBadge.className = 'campaign-place-tag';
      fpBadge.textContent = `${bDef.footprint.w}×${bDef.footprint.h}`;
      titleRow.appendChild(fpBadge);
    }
    if (Number(bDef?.popCap) > 0) {
      const popTag = document.createElement('span');
      popTag.className = 'campaign-place-tag';
      popTag.textContent = `+${bDef.popCap} Pop`;
      titleRow.appendChild(popTag);
    }

    const costRow = document.createElement('div');
    costRow.className = 'campaign-place-costs';
    const costLbl = document.createElement('span');
    costLbl.className = 'campaign-place-cost-lbl';
    costLbl.textContent = 'Cost:';
    costRow.appendChild(costLbl);
    appendCostChips(costRow, bDef?.cost, stockpile);

    const descEl = document.createElement('div');
    descEl.className = 'campaign-place-desc';
    if (bDef?.desc) {
      descEl.textContent = bDef.desc;
      descEl.title = bDef.desc;
    }

    const hint = document.createElement('div');
    hint.className = 'civ-sel-hint campaign-place-hint';
    hint.textContent = 'Click land to place · Shift+click to repeat · Right-click or Esc to cancel';

    info.append(titleRow, costRow);
    if (bDef?.desc) info.appendChild(descEl);
    info.appendChild(hint);

    const actions = document.createElement('div');
    actions.className = 'campaign-place-actions';
    const cancelBtn = makeCampaignCommandButton(
      'cancel',
      'Cancel',
      'Cancel building placement (Right-click or Esc)',
      () => {
        rtsController?.setPendingBuild?.(null);
        splineBuildTool?.disarm?.();
        onToolClear?.();
        onToolbarRefresh?.();
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      },
    );
    cancelBtn.classList.add('campaign-place-cancel');
    actions.appendChild(cancelBtn);

    card.append(thumb, info, actions);
    selBody.appendChild(card);
    restoreScroll();
    return;
}
