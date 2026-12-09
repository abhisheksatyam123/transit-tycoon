/**
 * Chronicle & Historical Milestones tab module for the Nation Command Hub.
 * Styled in the Railhead Dispatch palette:
 *   - Cast-iron charcoal base (#1c1a17), elevated panel (#23201c), inset (#181613), borders (#3a352e)
 *   - Drafting cream ink (#f3ede0), muted stone (#b5aa99)
 *   - Timetable brass (#e0a12b), signal green (#2e9b63)
 *   - Zero neon cyan, zero backdrop-filter.
 */
import { el, clear } from '../dom.js';
import { NATION_ERA_BY_ID } from '../../config/nationEras.js';
import { NATION_MILESTONES } from '../../simulation/nationChronicle.js';
import { getCurrentNationEra } from '../../simulation/nationProgress.js';

/** Railhead Dispatch design tokens (no neon cyan, no glassmorphism). */
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PALETTE = {
  bgBase: '#1c1a17',
  bgPanel: '#23201c',
  bgInset: '#181613',
  border: '#3a352e',
  ink: '#f3ede0',
  inkMuted: '#b5aa99',
  brass: '#e0a12b',
  green: '#2e9b63',
};

function formatEraTag(eraId) {
  if (!eraId) return 'Stone';
  const def = NATION_ERA_BY_ID[eraId];
  if (def) return def.shortName || def.name;
  return String(eraId)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function makeSectionTitle(text) {
  return el('div', {
    text,
    style: {
      fontSize: '11px',
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: '0.08em',
      color: PALETTE.brass,
      margin: '10px 0 6px',
      paddingBottom: '4px',
      borderBottom: `1px solid ${PALETTE.border}`,
    },
  });
}

function makeSummaryGrid(items) {
  const grid = el('div', {
    dataset: { role: 'chronicle-summary' },
    style: {
      display: 'grid',
      gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
      gap: '8px',
      marginBottom: '10px',
    },
  });
  for (const item of items) {
    grid.appendChild(
      el(
        'div',
        {
          dataset: { kpi: item.id },
          style: {
            background: PALETTE.bgPanel,
            border: `1px solid ${PALETTE.border}`,
            borderRadius: '4px',
            padding: '7px 9px',
          },
        },
        el('div', {
          text: item.label,
          style: {
            fontSize: '10px',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: PALETTE.inkMuted,
            marginBottom: '2px',
          },
        }),
        el('div', {
          text: item.value,
          style: {
            fontSize: '14px',
            fontWeight: '700',
            color: item.color || PALETTE.ink,
          },
        }),
      ),
    );
  }
  return grid;
}

/**
 * Pure helper summarizing unlocked chronicle entries, RP totals, and remaining milestones.
 *
 * @param {object} state game state
 * @returns {{
 *   unlockedCount: number,
 *   totalMilestones: number,
 *   totalRpBonus: number,
 *   entries: Array<object>,
 *   upcoming: Array<object>,
 * }}
 */
export function summarizeNationChronicle(state) {
  const rawEntries = state && Array.isArray(state.nationChronicle) ? state.nationChronicle : [];

  const entries = rawEntries
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const yearDiff = (Number(b.entry && b.entry.year) || 0) - (Number(a.entry && a.entry.year) || 0);
      if (yearDiff !== 0) return yearDiff;
      const monthDiff = (Number(b.entry && b.entry.month) || 0) - (Number(a.entry && a.entry.month) || 0);
      if (monthDiff !== 0) return monthDiff;
      const dayDiff = (Number(b.entry && b.entry.day) || 0) - (Number(a.entry && a.entry.day) || 0);
      if (dayDiff !== 0) return dayDiff;
      return b.idx - a.idx;
    })
    .map((item) => item.entry);

  const unlockedIds = new Set();
  if (state && Array.isArray(state.nationMilestonesUnlocked)) {
    for (const id of state.nationMilestonesUnlocked) {
      if (typeof id === 'string' && id) unlockedIds.add(id);
    }
  }
  let totalRpBonus = 0;
  for (const entry of entries) {
    if (entry && typeof entry.id === 'string' && entry.id) {
      unlockedIds.add(entry.id);
    }
    totalRpBonus += Number(entry && entry.rpBonus) || 0;
  }

  const upcoming = NATION_MILESTONES.filter((m) => !unlockedIds.has(m.id));
  const unlockedCount = Math.max(entries.length, unlockedIds.size);

  return {
    unlockedCount,
    totalMilestones: NATION_MILESTONES.length,
    totalRpBonus,
    entries,
    upcoming,
  };
}

/**
 * Render the Railhead Dispatch–styled Chronicle & Historical Milestones pane into `container`.
 *
 * @param {HTMLElement} container target pane container
 * @param {object} state game state
 * @returns {HTMLElement|null}
 */
export function renderChroniclePane(container, state) {
  if (!container) return null;
  clear(container);

  const summary = summarizeNationChronicle(state);
  const currentEra = getCurrentNationEra(state);
  const eraName = currentEra && currentEra.name ? currentEra.name : 'Stone Age';

  const root = el('div', {
    dataset: { role: 'chronicle-pane' },
    style: {
      background: PALETTE.bgBase,
      color: PALETTE.ink,
      fontSize: '12px',
    },
  });

  // 1. Top summary grid
  root.appendChild(
    makeSummaryGrid([
      {
        id: 'milestones-unlocked',
        label: 'Milestones Unlocked',
        value: `${summary.unlockedCount} / ${summary.totalMilestones}`,
        color: summary.unlockedCount > 0 ? PALETTE.green : PALETTE.ink,
      },
      {
        id: 'chronicle-rp',
        label: 'Chronicle RP Earned',
        value: `+${summary.totalRpBonus} RP`,
        color: PALETTE.brass,
      },
      {
        id: 'current-era',
        label: 'Current Era',
        value: eraName,
        color: PALETTE.ink,
      },
    ]),
  );

  // 2. Recorded History section
  root.appendChild(makeSectionTitle('Recorded History'));

  const historyList = el('div', {
    dataset: { role: 'recorded-history' },
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      marginBottom: '12px',
    },
  });

  if (summary.entries.length === 0) {
    historyList.appendChild(
      el(
        'div',
        {
          dataset: { role: 'chronicle-empty' },
          style: {
            background: PALETTE.bgInset,
            border: `1px solid ${PALETTE.border}`,
            borderRadius: '4px',
            padding: '12px',
            color: PALETTE.inkMuted,
            fontSize: '12px',
            lineHeight: '1.4',
          },
        },
        el('div', {
          text: 'No historical milestones recorded yet.',
          style: {
            color: PALETTE.ink,
            fontWeight: '700',
            marginBottom: '4px',
          },
        }),
        el('div', {
          text: 'Construct your first extractor, shelter citizens, or advance your era to log entries in the national chronicle.',
          style: {
            color: PALETTE.inkMuted,
            fontSize: '11px',
          },
        }),
      ),
    );
  } else {
    for (const entry of summary.entries) {
      const yearNum = Number.isFinite(entry.year) ? entry.year : 1;
      const dayNum = Number.isFinite(entry.day) ? entry.day : 1;
      const monthIdx = Number.isFinite(entry.month) ? Math.max(0, Math.min(11, Math.floor(entry.month))) : null;
      const stampText = monthIdx !== null
        ? `Year ${yearNum}, ${MONTH_NAMES[monthIdx]} Day ${dayNum}`
        : `Year ${yearNum}, Day ${dayNum}`;
      const rpBonus = Number(entry.rpBonus) || 0;

      const headerRow = el(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            marginBottom: '4px',
          },
        },
        el(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            },
          },
          el('span', {
            dataset: { role: 'entry-stamp' },
            text: stampText,
            style: {
              fontSize: '10px',
              fontWeight: '600',
              color: PALETTE.inkMuted,
              letterSpacing: '0.04em',
            },
          }),
          el('span', {
            dataset: { role: 'entry-era' },
            text: formatEraTag(entry.eraId),
            style: {
              fontSize: '10px',
              fontWeight: '600',
              color: PALETTE.inkMuted,
              background: PALETTE.bgInset,
              border: `1px solid ${PALETTE.border}`,
              borderRadius: '3px',
              padding: '1px 5px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            },
          }),
        ),
        el('span', {
          dataset: { role: 'entry-rp-badge' },
          text: `+${rpBonus} RP`,
          style: {
            fontSize: '10px',
            fontWeight: '700',
            color: PALETTE.brass,
            background: PALETTE.bgInset,
            border: `1px solid ${PALETTE.brass}`,
            borderRadius: '3px',
            padding: '1px 6px',
          },
        }),
      );

      historyList.appendChild(
        el(
          'div',
          {
            dataset: { chronicleEntry: entry.id || '' },
            style: {
              background: PALETTE.bgPanel,
              border: `1px solid ${PALETTE.border}`,
              borderLeft: `3px solid ${PALETTE.brass}`,
              borderRadius: '4px',
              padding: '8px 10px',
            },
          },
          headerRow,
          el('div', {
            dataset: { role: 'entry-title' },
            text: entry.title || 'Historical Milestone',
            style: {
              fontSize: '12px',
              fontWeight: '700',
              color: PALETTE.ink,
              marginBottom: '2px',
            },
          }),
          el('div', {
            dataset: { role: 'entry-summary' },
            text: entry.summary || '',
            style: {
              fontSize: '11px',
              color: PALETTE.inkMuted,
              lineHeight: '1.35',
            },
          }),
        ),
      );
    }
  }

  root.appendChild(historyList);

  // 3. Upcoming Milestones checklist
  root.appendChild(makeSectionTitle('Upcoming Milestones'));

  const upcomingList = el('div', {
    dataset: { role: 'upcoming-milestones' },
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: '5px',
    },
  });

  if (summary.upcoming.length === 0) {
    upcomingList.appendChild(
      el('div', {
        dataset: { role: 'upcoming-complete' },
        text: 'All national milestones have been unlocked.',
        style: {
          background: PALETTE.bgPanel,
          border: `1px solid ${PALETTE.green}`,
          borderRadius: '4px',
          padding: '8px 10px',
          color: PALETTE.green,
          fontWeight: '700',
          fontSize: '11px',
        },
      }),
    );
  } else {
    for (const milestone of summary.upcoming) {
      const rpBonus = Number(milestone.rpBonus) || 0;
      upcomingList.appendChild(
        el(
          'div',
          {
            dataset: { upcomingMilestone: milestone.id },
            style: {
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '8px',
              background: PALETTE.bgInset,
              border: `1px solid ${PALETTE.border}`,
              borderRadius: '4px',
              padding: '7px 10px',
            },
          },
          el(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              },
            },
            el('span', {
              text: '[ ]',
              style: {
                fontSize: '11px',
                fontWeight: '700',
                color: PALETTE.inkMuted,
                flexShrink: '0',
              },
            }),
            el(
              'div',
              {},
              el('div', {
                text: milestone.title,
                style: {
                  fontSize: '12px',
                  fontWeight: '600',
                  color: PALETTE.ink,
                  marginBottom: '2px',
                },
              }),
              el('div', {
                text: milestone.summary,
                style: {
                  fontSize: '11px',
                  color: PALETTE.inkMuted,
                  lineHeight: '1.3',
                },
              }),
            ),
          ),
          el('span', {
            dataset: { role: 'upcoming-rp-preview' },
            text: `+${rpBonus} RP`,
            style: {
              fontSize: '10px',
              fontWeight: '700',
              color: PALETTE.brass,
              background: PALETTE.bgPanel,
              border: `1px solid ${PALETTE.border}`,
              borderRadius: '3px',
              padding: '1px 6px',
              whiteSpace: 'nowrap',
              flexShrink: '0',
            },
          }),
        ),
      );
    }
  }

  root.appendChild(upcomingList);
  container.appendChild(root);
  return root;
}
