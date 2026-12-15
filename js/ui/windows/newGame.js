/**
 * New Game window: the one game — the 10,000-year campaign. Seed, map size, Start;
 * "Continue" resumes the autosave.
 */
import { el } from '../dom.js';
import { readSlot, slotMeta } from '../storage.js';
import { date, money } from '../format.js';
import { SINGULARITY_SCENARIO_ID } from '../newGamePrefs.js';

/**
 * Labeled form field.
 * @param {string} label
 * @param {HTMLElement} input
 * @returns {HTMLElement}
 */
export function field(label, input) {
  return el('label.field', null, el('span.field-label', { text: label }), input);
}

/**
 * @param {import('../app.js').App} app
 */
export function openNewGame(app) {
  // wm.open returns an already-open window as is (its DOM), so rebuild it on every open.
  if (app.wm.windows.has('newGame')) app.wm.close('newGame');
  return app.wm.open('newGame', {
    title: 'New Game',
    width: 440,
    build(body, win) {
      const seed = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', value: String(Math.floor(Math.random() * 1e6)) }));
      const dice = el('button.btn.sm', { type: 'button', text: '🎲', title: 'Random seed', onclick: () => { seed.value = String(Math.floor(Math.random() * 1e6)); } });
      const size = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: '64', text: '64 × 64 (small)' }),
        el('option', { value: '96', text: '96 × 96 (medium)' }),
        el('option', { value: '112', text: '112 × 112 (campaign)', selected: true }),
        el('option', { value: '128', text: '128 × 128 (large)' }),
        el('option', { value: '160', text: '160 × 160 (huge)' }),
        el('option', { value: '192', text: '192 × 192 (huge)' })));
      size.value = '112';
      const desc = el('div.scenario-desc.ng-scenario-desc', { text: '10,000 Years to Singularity: simulate 10,000 years of human history. Begin in 8000 BCE jungle, clear forest into agriculture to feed and grow your people, industrialize, trade via border customs, and achieve the Singularity.' });

      const launchGame = async () => {
        const s = Number(size.value);
        win.close();
        await app.newGame({
          scenario: SINGULARITY_SCENARIO_ID,
          seed: Number(seed.value) || 1,
          width: s, height: s,
        });
      };

      body.append(
        desc,
        field('Seed', el('span.inline', null, seed, dice)),
        field('Map size', size));
      const start = el('button.btn.primary', { type: 'button', text: 'Start new game' });
      start.addEventListener('click', () => launchGame());
      const row = el('div.btn-row', null, start);
      const meta = slotMeta('autosave');
      if (meta) {
        row.appendChild(el('button.btn', { type: 'button', text: `Continue (${date(meta.date)}, ${money(meta.money)})`, onclick: async () => {
          const status = readSlot('autosave');
          if (status.status !== 'ok') { app.toast('Autosave is corrupt', 'error', true); return; }
          if (await app.loadFromString(status.data)) win.close();
        } }));
      }
      body.appendChild(row);
    },
  });
}
