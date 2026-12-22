/** Icon + label command button used by the campaign selection cards. */

import { campaignCommandIconSvg } from './icons.js';

export function makeCampaignCommandButton(actionId, label, title, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'civ-campaign-cmd-btn';
  btn.dataset.campaignAction = actionId;
  btn.title = title;
  const ic = document.createElement('span');
  ic.className = 'campaign-cmd-icon';
  ic.setAttribute('aria-hidden', 'true');
  ic.innerHTML = campaignCommandIconSvg(actionId);
  const lb = document.createElement('span');
  lb.className = 'campaign-cmd-label';
  lb.textContent = label;
  btn.append(ic, lb);
  btn.addEventListener('click', onClick);
  return btn;
}
