/**
 * Contracts window: active timed contracts with live progress, plus open offers to accept.
 * Double-click any row to centre the view on its target town or industry.
 */
import { el, setText } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { heading, listOrEmpty } from '../common.js';
import { describeContract, contractTargetPos, listContracts } from '../../../simulation/company/contracts.js';
import { generalAmount } from '../../../simulation/company/prices.js';
import { getSetting } from '../../../simulation/core/settings.js';

/**
 * @param {import('../../core/app.js').App} app
 */
export function openContracts(app) {
  return app.wm.open('contracts', {
    title: 'Contracts',
    width: 460,
    build(body) {
      const summary = el('div.small.muted', { style: { marginBottom: '6px' } });
      const activeList = el('div.list');
      const offerList = el('div.list.scroll');
      body.append(summary, heading('Active contracts'), activeList, heading('Open offers'), offerList);

      return () => {
        const state = app.game.state;
        const { offers, active, completed, failed } = listContracts(state);
        setText(summary, `Completed: ${completed} · Failed: ${failed}`);

        listOrEmpty(activeList, active, (c) => `a${c.id}`,
          () => el('button.list-row', { type: 'button' }, el('span.name'), el('span.mono.num')),
          (row, c) => {
            row.title = 'Double-click: centre view on target';
            row.ondblclick = () => { const p = contractTargetPos(state, c); if (p) app.centerOn(p.x, p.y); };
            const rew = money(generalAmount(state, c.reward));
            setText(row.children[0], `${describeContract(state, c)} (${c.progress}/${c.target})`);
            setText(row.children[1], `${rew} · ${c.remainingMonths} mo`);
          }, 'No active contracts');

        listOrEmpty(offerList, offers, (c) => `o${c.id}`,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('button.btn.sm', { type: 'button', text: 'Accept' })),
          (row, c) => {
            row.ondblclick = () => { const p = contractTargetPos(state, c); if (p) app.centerOn(p.x, p.y); };
            const rew = money(generalAmount(state, c.reward));
            setText(row.children[0], describeContract(state, c));
            setText(row.children[1], `${rew} · ${c.durationMonths} mo`);
            row.children[2].onclick = () => app.exec(app.game.acceptContract(c.id));
          }, getSetting(state, 'contracts') ? 'No open offers yet: new contracts are offered at the start of most months' : 'No open contract offers (enable Contracts in Settings)');
      };
    },
  });
}
