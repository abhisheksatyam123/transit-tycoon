/**
 * Dispatch-Styled News Archive window (newest first, Wave 19B).
 * Click an item with a location to jump there. Filter via quick category pills or full dropdown;
 * Clear hides current items from this view only; "Message settings" sets Off / Summary / Full.
 */
import { el, setText } from '../../core/dom.js';
import { localizeMoneyText } from '../../hud/newsMoney.js';
import { currentCurrency } from '../../core/units.js';
import { listOrEmpty } from '../common.js';
import { NEWS_CATEGORIES, newsCategoryOf } from '../../../simulation/core/news.js';
import { loadNewsPrefs, saveNewsPrefs, newsLevel, defaultNewsLevel, NEWS_LEVELS, NEWS_LEVEL_LABEL } from '../../prefs/newsPrefs.js';

/** Quick filter pills for the dispatch-styled news archive. */
const DISPATCH_PILLS = [
  { id: 'all', label: 'All' },
  { id: 'republic', label: 'State Dispatch' },
  { id: 'era', label: 'Era Milestone' },
  { id: 'economy', label: 'Economy' },
  { id: 'accident', label: 'Accident' },
  { id: 'arrival', label: 'Arrival' },
];

const ERA_MILESTONE_RE = /^(Entered Age |Researched |DIRECTIVE FYP-)/i;

/** Classify a news item into a compact display badge (label + accent color). */
function dispatchBadgeFor(item) {
  const cat = newsCategoryOf(item);
  if (item && ERA_MILESTONE_RE.test(item.text || '')) {
    return { label: 'Era Milestone', color: '#c98b1c' };
  }
  if (cat === 'republic') return { label: 'State Dispatch', color: '#b84a39' };
  if (cat === 'economy' || cat === 'production') return { label: 'Economy', color: '#3b82b8' };
  if (cat === 'accident') return { label: 'Accident', color: '#dc2626' };
  if (cat === 'arrival') return { label: 'Arrival', color: '#16a34a' };
  if (cat === 'newVehicle') return { label: 'Fleet', color: '#6b5ce7' };
  if (cat === 'subsidy') return { label: 'Subsidy', color: '#d97706' };
  return { label: 'Bulletin', color: '#78716c' };
}

/** True when a news item matches the active filter (`all`, `era`, or a `NEWS_CATEGORIES` id). */
function matchesFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'era') return Boolean(item && ERA_MILESTONE_RE.test(item.text || ''));
  return newsCategoryOf(item) === filter;
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openNews(app) {
  return app.wm.open('news', {
    title: 'News & Dispatches',
    width: 440,
    build(body) {
      // UI-only state: how many items were already in the history when Clear was pressed
      let clearedAfter = null; // the newest item at Clear time (object identity survives history trimming)
      let filter = 'all';

      const pillButtons = new Map();
      const setFilter = (next) => {
        filter = next;
        if (next === 'era') select.value = 'all';
        else select.value = next;
        for (const [id, btn] of pillButtons.entries()) {
          btn.classList.toggle('primary', id === filter);
        }
        refreshNow();
      };

      const pillBar = el('div.news-pills', {
        style: 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;',
      });
      for (const p of DISPATCH_PILLS) {
        const btn = el('button.btn.sm' + (p.id === 'all' ? '.primary' : ''), {
          type: 'button',
          text: p.label,
          onclick: () => setFilter(p.id),
        });
        pillButtons.set(p.id, btn);
        pillBar.appendChild(btn);
      }

      const select = el('select.input', { 'aria-label': 'Filter news by category', title: 'Show only this category' },
        el('option', { value: 'all', text: 'All categories' }),
        ...NEWS_CATEGORIES.map((c) => el('option', { value: c.id, text: c.label })));
      select.addEventListener('change', () => setFilter(select.value));

      const clearBtn = el('button.btn.sm', { type: 'button', text: 'Clear', title: 'Hide the current items from this list (history is kept)',
        onclick: () => { const all = app.game.state.news; clearedAfter = all.length ? all[all.length - 1] : null; refreshNow(); } });
      const settingsBtn = el('button.btn.sm', { type: 'button', text: 'Message settings', title: 'Choose Off / Summary / Full for each news category',
        onclick: () => openNewsSettings(app) });
      const bar = el('div.btn-row', null, select, clearBtn, settingsBtn);
      const list = el('div.list.scroll.news-list');
      body.append(pillBar, bar, list);

      let refreshNow = () => {};
      const update = () => {
        const all = app.game.state.news;
        const prefs = loadNewsPrefs();
        const cut = clearedAfter ? all.indexOf(clearedAfter) : -1; // -1 = already trimmed away: all items are newer
        const start = clearedAfter && cut < 0 ? 0 : cut + 1;
        const shown = all.map((n, i) => ({ n, i }))
          .filter(({ i, n }) => i >= start && matchesFilter(n, filter))
          .reverse();
        listOrEmpty(list, shown, (it) => (it.n.id != null ? String(it.n.id) : `${it.n.date ?? it.n.day ?? 0}:${newsCategoryOf(it.n)}:${it.n.text}`),
          (it) => {
            const badge = dispatchBadgeFor(it.n);
            const pillEl = el('span.news-cat-pill', {
              text: badge.label,
              style: `display:inline-block;padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;background:${badge.color};color:#fff;margin-right:6px;flex-shrink:0;`,
            });
            const metaRow = el('span.news-meta', { style: 'display:flex;align-items:center;gap:4px;margin-bottom:2px;' },
              pillEl,
              el('span.mono.news-date'));
            return el('button.news-item.' + (it.n.kind || 'info'), {
              type: 'button',
              disabled: typeof it.n.x !== 'number',
              style: 'display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:2px;padding:6px 8px;',
              onclick: () => { if (typeof it.n.x === 'number') app.centerOn(it.n.x, it.n.y); },
            }, metaRow, el('span.news-text'));
          },
          (row, it) => {
            const meta = row.firstChild;
            const dateEl = meta && meta.lastChild;
            if (dateEl) setText(dateEl, it.n.dateStr || '');
            setText(row.lastChild, localizeMoneyText(it.n.text, currentCurrency()));
            const cat = newsCategoryOf(it.n);
            const lvl = newsLevel(prefs, cat);
            row.classList.toggle('news-off', lvl === 'off');
            row.classList.toggle('news-dispatch', cat === 'republic');
            row.title = `${NEWS_CATEGORIES.find((c) => c.id === cat)?.label || ''} (${NEWS_LEVEL_LABEL[lvl]})`;
          }, filter === 'all' ? 'No news yet' : 'No dispatches in this category');
      };
      refreshNow = update;
      return update;
    },
  });
}

/**
 * Message settings: one row per category with an Off / Summary / Full selector.
 * @param {import('../../core/app.js').App} app
 */
function openNewsSettings(app) {
  return app.wm.open('newsSettings', {
    title: 'Message settings',
    width: 420,
    build(body) {
      const note = el('div.muted.small', { text: 'Off: not shown (kept in the News history). Summary: ticker line and sound. Full: also a pop-up message.' });
      const rows = NEWS_CATEGORIES.map((c) => {
        const sel = el('select.input', { 'aria-label': c.label, title: c.label },
          ...NEWS_LEVELS.map((l) => el('option', { value: l, text: NEWS_LEVEL_LABEL[l] })));
        sel.addEventListener('change', () => {
          const prefs = { ...loadNewsPrefs(), [c.id]: sel.value };
          saveNewsPrefs(prefs);
        });
        return { c, sel, row: el('div.btn-row', null, el('span', { text: c.label, style: { flex: '1' } }), sel) };
      });
      const resetBtn = el('button.btn.sm', { type: 'button', text: 'Reset to defaults', onclick: () => {
        saveNewsPrefs({});
        for (const r of rows) r.sel.value = defaultNewsLevel(r.c.id);
      } });
      body.append(note, ...rows.map((r) => r.row), el('div.btn-row', null, resetBtn));
      return () => {
        const prefs = loadNewsPrefs();
        for (const r of rows) if (r.sel.value !== newsLevel(prefs, r.c.id)) r.sel.value = newsLevel(prefs, r.c.id);
      };
    },
  });
}
