/**
 * Objective result dialog: shown when the scenario objective is won or lost.
 */
import { el } from '../dom.js';
import { describeObjective } from '../../simulation/objective.js';

/**
 * @param {import('../app.js').App} app
 */
export function openObjective(app) {
  const obj = app.game.state.objective;
  return app.wm.open('objective', {
    title: obj && obj.status === 'won' ? 'Objective achieved' : 'Objective failed',
    width: 340,
    build(body, win) {
      if (!obj) { body.append(el('p', { text: 'No objective.' })); return null; }
      const st = app.game.state;
      const won = obj.status === 'won';
      const btns = [
        el('button.btn.primary', { type: 'button', text: 'Continue playing', onclick: () => win.close() }),
      ];
      if (!won && st && st.scenario) {
        btns.push(el('button.btn', {
          type: 'button',
          text: 'Retry scenario',
          onclick: () => {
            win.close();
            const retryOpts = {
              scenario: st.scenario,
              seed: st.seed,
              width: st.map?.width,
              height: st.map?.height,
            };
            if (st.mapgen && Object.keys(st.mapgen).length) retryOpts.mapgen = { ...st.mapgen };
            if (st.settings && Object.keys(st.settings).length) retryOpts.settings = { ...st.settings };
            if (st.nation && st.nation.enabled) retryOpts.nationMode = true;
            if (typeof app.newGame === 'function') app.newGame(retryOpts);
          },
        }));
      }
      btns.push(el('button.btn', { type: 'button', text: 'New game', onclick: () => { win.close(); app.open('newGame'); } }));
      body.append(
        el('p.lead', { text: won ? 'Congratulations! You completed the scenario objective.' : 'You did not reach the objective in time.' }),
        el('p.muted', { text: describeObjective(obj) }),
        el('div.btn-row', null, ...btns));
      return null;
    },
  });
}
