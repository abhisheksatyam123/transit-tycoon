/**
 * First-start Goals hint for scenario games (shared by the URL boot and the title menu).
 */

/** Storage key: set once the first-run Goals hint has been shown (never repeat it). */
export const GOALS_DISMISSED_KEY = 'tt-goals-dismissed';

/**
 * First start of a scenario game: point at the Goals window with a one-line toast.
 *
 * It used to auto-open the Goals window, which covered the map on first load. The objective
 * remains one keypress away (O / the Goals toolbar button), so a hint is enough.
 * Only for scenario games, never on loads, and not after it has been shown once.
 * @param {any} app
 * @param {any} game
 */
export function maybeOpenGoals(app, game) {
  if (!game.state.scenario || game.state.scenario === 'random') return;
  let dismissed = false;
  try { dismissed = localStorage.getItem(GOALS_DISMISSED_KEY) === '1'; } catch { /* storage blocked */ }
  if (dismissed) return;
  try { localStorage.setItem(GOALS_DISMISSED_KEY, '1'); } catch { /* ignore */ }
  app.toast('Goals: press O to see your objective', 'info');
}
