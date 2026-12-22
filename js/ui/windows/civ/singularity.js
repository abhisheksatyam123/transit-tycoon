/**
 * Singularity Research & Market Window:
 * Tracks Factorio-style product manufacturing -> wealth sales -> R&D investment -> Achieving Singularity.
 */
import { el } from '../../core/dom.js';
import { num } from '../../core/format.js';
import { heading } from '../common.js';
import { gaugeBarSvg } from '../../core/svgCharts.js';
import { SINGULARITY_STAGES, PRODUCT_MARKET_PRICES } from '../../../config/progression/singularity.js';
import {
  getSingularitySummary,
  investWealthInResearch,
  advanceSingularityStage,
} from '../../../simulation/progression/singularity.js';

/**
 * Open the Singularity Research & Market dashboard.
 * @param {import('../../core/app.js').App} app
 */
export function openSingularity(app) {
  return app.wm.open('singularity', {
    title: 'Singularity Protocol — Research & Market',
    width: 390,
    build(body) {
      const hero = el('div', { style: { marginBottom: '8px' } });
      const stageBox = el('div', { style: { marginBottom: '8px' } });
      const actions = el('div.btn-row', { style: { flexWrap: 'wrap', gap: '6px', marginBottom: '8px' } });
      const statusMsg = el('div.small.muted', { style: { minHeight: '16px', marginBottom: '6px' } });
      const marketBox = el('div.small', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' } });

      const fundBtn = (label, amt) => el('button.btn', {
        type: 'button',
        text: label,
        onclick: () => {
          const r = investWealthInResearch(app.game.state, amt);
          statusMsg.textContent = r.ok
            ? `Invested $${num(r.spent)} → +${Math.round(r.rpGained)} RP`
            : (r.error || 'Could not invest');
          refresh();
        },
      });

      const advanceBtn = el('button.btn.primary', {
        type: 'button',
        text: 'Advance Stage',
        onclick: () => {
          const r = advanceSingularityStage(app.game.state);
          if (r.ok) {
            statusMsg.textContent = r.achieved
              ? 'SINGULARITY ACHIEVED! Self-improving core online.'
              : `Unlocked ${r.stageName}!`;
            app.toast?.(statusMsg.textContent, 'good');
          } else {
            statusMsg.textContent = r.error || 'Requirements not met';
          }
          refresh();
        },
      });

      const navHistoryBtn = el('button.btn', {
        type: 'button',
        text: 'History & Tech',
        onclick: () => app.open?.('history10k'),
      });

      const navTradeBtn = el('button.btn', {
        type: 'button',
        text: 'Border Customs',
        onclick: () => app.open?.('trade'),
      });

      actions.append(
        fundBtn('Fund $50k R&D', 50000),
        fundBtn('Fund $250k R&D', 250000),
        advanceBtn,
        navHistoryBtn,
        navTradeBtn,
      );

      body.append(
        hero,
        heading('Active Research Milestone'),
        stageBox,
        actions,
        statusMsg,
        heading('Product Market Sale Prices ($/unit)'),
        marketBox,
      );

      const refresh = () => {
        const st = app.game.state;
        const s = getSingularitySummary(st);

        hero.innerHTML =
          `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;">` +
          `<b>${s.achieved ? 'SINGULARITY ACHIEVED' : `Progress to Singularity: ${s.overallPct}%`}</b>` +
          `<span class="mono small">RP: ${num(s.researchPoints)} · R&D: $${num(s.wealthInvested)}</span>` +
          `</div>` +
          gaugeBarSvg(s.overallPct, 100, { width: 350, height: 12, color: s.achieved ? '#06b6d4' : '#8b5cf6' }) +
          `<div class="small muted" style="margin-top:4px;">` +
          `Bonuses: Factory ×${s.bonuses.factoryMult.toFixed(2)} · Research ×${s.bonuses.researchMult.toFixed(2)} · Workers ×${s.bonuses.workerReqMult.toFixed(2)}` +
          `</div>`;

        if (s.achieved) {
          stageBox.innerHTML = `<div class="small" style="color:#06b6d4;"><b>All ${s.totalStages} stages completed${s.achievedYear ? ` in ${s.achievedYear}` : ''}!</b> Total product sales: $${num(s.totalSalesRevenue)}.</div>`;
          advanceBtn.disabled = true;
          advanceBtn.textContent = 'Singularity Achieved';
        } else if (s.stage) {
          const reqRows = Object.entries(s.stage.requiredGoods || {}).map(([cargo, req]) => {
            const have = s.contributedGoods[cargo] || 0;
            const pct = Math.min(100, Math.round((have / req) * 100));
            return `<div class="small">${cargo}: <b>${num(have)} / ${num(req)}</b> (${pct}%)</div>`;
          }).join('');
          const rpPct = Math.min(1, s.researchPoints / Math.max(1, s.stage.rpCost));
          const wPct = Math.min(1, s.wealthInvested / Math.max(1, s.stage.wealthCost));
          stageBox.innerHTML =
            `<div><b>${s.stage.name}</b> (${s.stageIndex + 1}/${SINGULARITY_STAGES.length})</div>` +
            `<div class="small muted" style="margin:2px 0 6px;">${s.stage.desc}</div>` +
            `<div class="small">Research Points: <b>${num(s.researchPoints)} / ${num(s.stage.rpCost)}</b></div>` +
            gaugeBarSvg(rpPct, 1, { width: 350, height: 8, color: '#38bdf8' }) +
            `<div class="small" style="margin-top:4px;">R&D Wealth: <b>$${num(s.wealthInvested)} / $${num(s.stage.wealthCost)}</b></div>` +
            gaugeBarSvg(wPct, 1, { width: 350, height: 8, color: '#22c55e' }) +
            `<div style="margin-top:4px;">${reqRows}</div>`;
          advanceBtn.disabled = !s.readyToAdvance;
          advanceBtn.textContent = s.stageIndex === SINGULARITY_STAGES.length - 1
            ? 'Launch Singularity Core'
            : `Unlock Stage ${s.stageIndex + 1}`;
        }

        const topProducts = ['COAL', 'IORE', 'STEL', 'BORD', 'BMAT', 'FOOD', 'FUEL', 'GOOD', 'MACH', 'ELEC', 'ROBO'];
        marketBox.innerHTML = topProducts
          .filter((id) => PRODUCT_MARKET_PRICES[id])
          .map((id) => `<div style="padding:3px 5px;border:1px solid rgba(148,163,184,0.2);border-radius:4px;"><b>${id}</b><div class="mono">$${PRODUCT_MARKET_PRICES[id]}</div></div>`)
          .join('');
      };

      refresh();
      return refresh;
    },
  });
}
