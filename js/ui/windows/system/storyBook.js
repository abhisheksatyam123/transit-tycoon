/**
 * Live Mode-Aware Chronicle & Story Book window (Wave 19B).
 *
 * - Classic Mode: classic Story Book chapters (read state in localStorage 'tt-story-v1') + live Town Milestones.
 * - Republic / Tech-Driven Mode: unlocked Era I–VI broadsheet chapters, Five-Year Plan Directives ledger,
 *   and top named town milestones directly from `state`.
 */
import { el, setText, clear } from '../../core/dom.js';
import { TECH_AGES } from '../../../config/progression/techTree.js';
import { REPUBLIC_FIVE_YEAR_GOALS } from '../../../simulation/company/randomGoals.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { getCurrentTechAge } from '../../../simulation/progression/techTree.js';

const LS_KEY = 'tt-story-v1';

const STORY_PAGES = [
  { id: 'ch1', title: 'Chapter 1: First Tracks', text: 'A small town waits for its first train. Lay tracks, build a station, and carry people and goods to grow it.', unlock: 0 },
  { id: 'ch2', title: 'Chapter 2: The Network Grows', text: 'One station is not enough. Connect a second town and watch passengers and cargo flow between them.', unlock: 1 },
  { id: 'ch3', title: 'Chapter 3: Money Matters', text: 'Routes earn money, but upkeep costs too. Balance your finances and keep the company in the black.', unlock: 2 },
  { id: 'ch4', title: 'Chapter 4: Industry Joins In', text: 'Factories need coal, timber and steel. Link industries into a supply chain and multiply your profits.', unlock: 3 },
  { id: 'ch5', title: 'Chapter 5: The Grand Objective', text: 'Every tycoon has a goal. Complete the final objectives to see your name in the Hall of Fame.', unlock: 4 },
];

function loadStoryProgress() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
  } catch (_) {}
  const p = { read: {}, current: STORY_PAGES[0].id };
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch (_) {}
  return p;
}
function saveStoryProgress(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch (_) {} }

/** Number of completed goals, best-effort from the game. */
function completedGoalCount(app) {
  try {
    const snap = app?.game?.goals?.();
    if (snap && typeof snap.completed === 'number') return snap.completed;
    const st = app?.game?.state;
    if (Array.isArray(st?.goals)) return st.goals.filter((g) => g.done).length;
    if (st?.objective?.status === 'won') return 99;
  } catch (_) {}
  return 0;
}

/**
 * Cheap signature of the goal state (tick / objective / done flags). The full goals snapshot is only
 * rebuilt when this changes, so a paused game does not call it every 250 ms.
 */
export function storySignature(app) {
  const st = app?.game?.state;
  const done = Array.isArray(st?.goals) ? st.goals.map((g) => (g && g.done ? '1' : '0')).join('') : '';
  return `${st?.tick ?? 0}|${st?.objective?.status || ''}|${done}`;
}

/**
 * Cached completed-goal reader: the full goals snapshot is only taken when storySignature changes.
 * Exported so the 250 ms refresh gate is testable without a DOM.
 */
export function makeCompletedGoalReader(app) {
  let sig = '', completed = 0;
  return () => {
    const next = storySignature(app);
    if (next !== sig) {
      sig = next;
      completed = completedGoalCount(app);
    }
    return completed;
  };
}

/** Milestone rank label for a town's current population. */
function townMilestoneTier(pop) {
  if (pop >= 12000) return 'Metropolis (12,000+)';
  if (pop >= 8000) return 'Major City (8,000+)';
  if (pop >= 5000) return 'Regional Hub (5,000+)';
  if (pop >= 3000) return 'Industrial City (3,000+)';
  if (pop >= 2000) return 'Growing Town (2,000+)';
  if (pop >= 1000) return 'Township (1,000+)';
  if (pop >= 500) return 'Railhead Settlement (500+)';
  return 'Village';
}

/** Render top named town milestones from `state.towns`. */
function renderTownMilestones(container, app) {
  clear(container);
  const towns = Array.isArray(app?.game?.state?.towns) ? app.game.state.towns : [];
  const top = towns.slice().sort((a, b) => (b.population || 0) - (a.population || 0)).slice(0, 5);
  container.appendChild(el('h4', {
    text: 'Top Town Milestones',
    style: 'margin:12px 0 6px 0;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted,#b9af9b);',
  }));
  if (!top.length) {
    container.appendChild(el('p.small.muted', { text: 'No settlements recorded yet.' }));
    return;
  }
  const ul = el('div.story-towns', { style: 'display:flex;flex-direction:column;gap:4px;' });
  for (const t of top) {
    const pop = Math.round(t.population || 0);
    ul.appendChild(el('button.btn.sm', {
      type: 'button',
      style: 'display:flex;justify-content:space-between;align-items:center;text-align:left;width:100%;',
      onclick: () => { if (typeof t.x === 'number' && typeof t.y === 'number') app?.centerOn?.(t.x, t.y); },
    },
    el('span', { text: `${t.name} — ${pop.toLocaleString()}` }),
    el('span.small.muted', { text: townMilestoneTier(pop) })));
  }
  container.appendChild(ul);
}

/** Build the Republic / Tech-Driven Ages live Chronicle view. */
function buildChronicleView(body, app) {
  const list = el('div.story-list');
  const masthead = el('div.small.muted', { style: 'text-transform:uppercase;letter-spacing:0.08em;font-size:10px;margin-bottom:4px;' });
  const head = el('h3.story-title');
  const text = el('p.story-text');
  const shift = el('p.small.muted');
  const directivesBox = el('div.story-directives');
  const townsBox = el('div.story-towns-box');
  body.append(el('div.story-wrap', null, list, el('div.story-page', null, masthead, head, text, shift, directivesBox, townsBox)));

  let selectedEraId = TECH_AGES[0].id;
  let sig = '';

  const render = () => {
    const st = app?.game?.state;
    const curAge = getCurrentTechAge(st) || TECH_AGES[0];
    const doneIds = Array.isArray(st?.rgoals?.done) ? st.rgoals.done : [];
    const townKey = (st?.towns || []).slice(0, 5).map((t) => `${t.name}:${t.population}`).join(',');
    const k = `${curAge.index}|${selectedEraId}|${doneIds.join(',')}|${townKey}`;
    if (k === sig) return;
    sig = k;

    clear(list);
    for (const era of TECH_AGES) {
      const unlocked = era.index <= curAge.index;
      list.appendChild(el('button.btn.story-item' + (era.id === selectedEraId ? '.active' : '') + (unlocked ? '' : '.locked'), {
        type: 'button',
        disabled: unlocked ? null : true,
        text: unlocked ? `Era ${era.roman}: ${era.shortName}` : `🔒 Era ${era.roman}: ${era.shortName}`,
        onclick: () => { selectedEraId = era.id; sig = ''; render(); },
      }));
    }

    const era = TECH_AGES.find((a) => a.id === selectedEraId) || curAge;
    const isUnlocked = era.index <= curAge.index;
    setText(masthead, isUnlocked ? (era.masthead || `Era ${era.roman}`) : `LOCKED · ERA ${era.roman}`);
    setText(head, isUnlocked ? (era.headline || era.name) : era.name);
    setText(text, isUnlocked ? (era.narrative || era.desc) : 'Research higher-tier technologies in the Tech Tree to unlock this Era chronicle.');
    setText(shift, isUnlocked && era.worldShift ? `World Shift: ${era.worldShift}` : '');

    // Five-Year Plan Directives summary
    clear(directivesBox);
    directivesBox.appendChild(el('h4', {
      text: `Five-Year Plan Directives (${doneIds.length} / ${REPUBLIC_FIVE_YEAR_GOALS.length})`,
      style: 'margin:12px 0 6px 0;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted,#b9af9b);',
    }));
    const completedList = REPUBLIC_FIVE_YEAR_GOALS.filter((g) => doneIds.includes(g.id));
    const nextGoal = REPUBLIC_FIVE_YEAR_GOALS.find((g) => !doneIds.includes(g.id)) || null;
    if (completedList.length === 0 && nextGoal) {
      directivesBox.appendChild(el('p.small', { text: `Active ${nextGoal.directiveCode}: ${nextGoal.title} — ${nextGoal.briefing}` }));
    } else {
      for (const g of completedList.slice(-4)) {
        directivesBox.appendChild(el('div.small', {
          text: `✔ ${g.directiveCode} · ${g.title}`,
          style: 'margin-bottom:3px;color:var(--good,#4ade80);',
        }));
      }
      if (nextGoal) {
        directivesBox.appendChild(el('div.small.muted', {
          text: `Next ${nextGoal.directiveCode}: ${nextGoal.title}`,
          style: 'margin-top:4px;',
        }));
      }
    }

    renderTownMilestones(townsBox, app);
  };
  render();
  return render;
}

export function openStoryBook(app) {
  const st = app?.game?.state;
  const isChronicleMode = Boolean(
    getSetting(st, 'republicMode') === true ||
    getSetting(st, 'techDrivenAges') === true,
  );
  return app.wm.open('storyBook', {
    title: isChronicleMode ? 'Republic Chronicle' : 'Story Book',
    width: 560,
    build(body) {
      if (isChronicleMode) return buildChronicleView(body, app);

      const progress = loadStoryProgress();
      const list = el('div.story-list');
      const head = el('h3.story-title');
      const text = el('p.story-text');
      const status = el('p.small.muted');
      const done = el('button.btn', { type: 'button', text: 'Mark chapter read' });
      const townsBox = el('div.story-towns-box');
      body.append(el('div.story-wrap', null, list, el('div.story-page', null, head, text, status, done, townsBox)));
      const readCompleted = makeCompletedGoalReader(app);
      let sig = '';
      const render = () => {
        const completed = readCompleted();
        const unlocked = STORY_PAGES.map((p) => completed >= p.unlock);
        const cur = progress.current || STORY_PAGES[0].id;
        const page = STORY_PAGES.find((p) => p.id === cur) || STORY_PAGES[0];
        const isUnlocked = unlocked[STORY_PAGES.indexOf(page)];
        const townKey = (app?.game?.state?.towns || []).slice(0, 5).map((t) => `${t.name}:${t.population}`).join(',');
        const k = JSON.stringify([completed, cur, isUnlocked, Object.keys(progress.read || {}).length, townKey]);
        if (k === sig) return;
        sig = k;
        clear(list);
        STORY_PAGES.forEach((p, i) => {
          const u = unlocked[i];
          const read = Boolean(progress.read?.[p.id]);
          list.appendChild(el('button.btn.story-item' + (p.id === cur ? '.active' : '') + (u ? '' : '.locked'), {
            type: 'button', disabled: u ? null : true,
            text: (u ? (read ? '✔ ' : '') + p.title : '🔒 ' + p.title),
            onclick: () => { progress.current = p.id; saveStoryProgress(progress); sig = ''; render(); },
          }));
        });
        setText(head, page.title);
        setText(text, isUnlocked ? page.text : 'Locked. Complete more goals to unlock this chapter.');
        setText(status, isUnlocked ? `${completed} goal(s) complete. ${Object.keys(progress.read || {}).length} chapter(s) read.` : `Requires ${page.unlock} completed goal(s) — you have ${completed}.`);
        done.style.display = isUnlocked ? '' : 'none';
        done.onclick = () => { progress.read = progress.read || {}; progress.read[page.id] = true; saveStoryProgress(progress); sig = ''; render(); };
        renderTownMilestones(townsBox, app);
      };
      render();
      return render;
    },
  });
}
