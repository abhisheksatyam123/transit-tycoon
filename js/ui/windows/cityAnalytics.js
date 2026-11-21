/**
 * City Analytics & SVG Trend Charts window (Round 20 Track 4 + Round 21 Track D):
 *  - Displays KPI cards and inline SVG sparklines for Treasury, City Happiness %,
 *    Transit Mode Share %, Traffic Flow %, and Freight Delivered.
 *  - Displays secondary summary KPIs (Population, Active Cars, Monthly Profit, History Window).
 *  - Provides a one-click "Auto-Space Bunched Lines" button calling
 *    `app.game.autoSpaceAllBunchedLines?.()`.
 *  - Displays a Per-Line Headway & Fleet Health Inspector reading
 *    `app.game?.getAllLineHeadways?.() || []` with per-line Space and Follow actions.
 */
import { el, setText } from '../dom.js';
import { money, signedMoney, num, monthName } from '../format.js';
import { kvGrid, heading } from './common.js';
import { buildAnalyticsCsv, buildAnalyticsJsonReport, downloadTextFile } from '../analyticsExport.js';
import { MAX_HISTORY_MONTHS, getCityAnalyticsHistory } from '../../simulation/cityAnalytics.js';

const SPARKLINE_W = 220;
const SPARKLINE_H = 48;
const SPARKLINE_PAD = 5;

const KIND_BADGE_STYLES = {
  metro: { color: '#38bdf8', bg: 'rgba(56,189,248,0.14)', border: 'rgba(56,189,248,0.38)' },
  bus: { color: '#fbbf24', bg: 'rgba(251,191,36,0.14)', border: 'rgba(251,191,36,0.38)' },
  tram: { color: '#a78bfa', bg: 'rgba(167,139,250,0.14)', border: 'rgba(167,139,250,0.38)' },
  train: { color: '#4ade80', bg: 'rgba(74,222,128,0.14)', border: 'rgba(74,222,128,0.38)' },
};

const METRIC_CARDS = [
  {
    key: 'treasury',
    label: 'Treasury',
    color: '#38bdf8',
    formatValue: (v) => money(v),
    formatDelta: (d) => signedMoney(d),
    fixedRange: null,
  },
  {
    key: 'happiness',
    label: 'City Happiness %',
    color: '#4ade80',
    formatValue: (v) => `${Math.round(v)}%`,
    formatDelta: (d) => `${d > 0 ? '+' : ''}${Math.round(d)}%`,
    fixedRange: { min: 0, max: 100 },
  },
  {
    key: 'modeSharePct',
    label: 'Transit Mode Share %',
    color: '#a78bfa',
    formatValue: (v) => `${Math.round(v)}%`,
    formatDelta: (d) => `${d > 0 ? '+' : ''}${Math.round(d)}%`,
    fixedRange: { min: 0, max: 100 },
  },
  {
    key: 'trafficFlowPct',
    label: 'Traffic Flow %',
    color: '#fbbf24',
    formatValue: (v) => `${Math.round(v)}%`,
    formatDelta: (d) => `${d > 0 ? '+' : ''}${Math.round(d)}%`,
    fixedRange: { min: 0, max: 100 },
  },
  {
    key: 'freightDelivered',
    label: 'Freight Delivered',
    color: '#f97316',
    formatValue: (v) => `${num(v)} t`,
    formatDelta: (d) => `${d > 0 ? '+' : ''}${num(d)} t`,
    fixedRange: null,
  },
];

function escapeAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtCoord(n) {
  return Number(n).toFixed(1);
}

/**
 * Build an inline SVG sparkline with a polyline, subtle area fill, and latest-value dot.
 * Handles 0, 1, or N values gracefully.
 *
 * @param {number[]} values
 * @param {{
 *   width?: number,
 *   height?: number,
 *   color?: string,
 *   stroke?: string,
 *   min?: number,
 *   max?: number,
 *   label?: string,
 * }} [opts]
 * @returns {string}
 */
export function buildSparklineSvg(values, opts = {}) {
  const w = Number.isFinite(Number(opts.width)) && Number(opts.width) > 0 ? Number(opts.width) : SPARKLINE_W;
  const h = Number.isFinite(Number(opts.height)) && Number(opts.height) > 0 ? Number(opts.height) : SPARKLINE_H;
  const pad = Math.min(SPARKLINE_PAD, w / 6, h / 6);
  const stroke = String(opts.color || opts.stroke || '#38bdf8');
  const ariaLabel = escapeAttr(opts.label || 'Trend sparkline');

  const series = Array.isArray(values)
    ? values.map((v) => Number(v)).filter((v) => Number.isFinite(v))
    : [];

  const baselineY = h - pad;
  const midY = h / 2;

  if (series.length === 0) {
    return (
      `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${ariaLabel}">` +
      `<line x1="${fmtCoord(pad)}" y1="${fmtCoord(midY)}" x2="${fmtCoord(w - pad)}" y2="${fmtCoord(midY)}" stroke="rgba(148,163,184,0.3)" stroke-width="1.2" stroke-dasharray="4 4" />` +
      `<text x="${fmtCoord(w / 2)}" y="${fmtCoord(midY - 4)}" text-anchor="middle" fill="#64748b" font-size="9" font-family="monospace">No data yet</text>` +
      '</svg>'
    );
  }

  if (series.length === 1) {
    const x0 = fmtCoord(pad);
    const x1 = fmtCoord(w - pad);
    const y = fmtCoord(midY);
    const baseY = fmtCoord(baselineY);
    const linePts = `${x0},${y} ${x1},${y}`;
    const areaPts = `${x0},${baseY} ${linePts} ${x1},${baseY}`;
    return (
      `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${ariaLabel}">` +
      `<polygon points="${areaPts}" fill="${escapeAttr(stroke)}" fill-opacity="0.14" />` +
      `<polyline points="${linePts}" fill="none" stroke="${escapeAttr(stroke)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />` +
      `<circle cx="${x1}" cy="${y}" r="3.4" fill="${escapeAttr(stroke)}" stroke="#0f172a" stroke-width="1.2" />` +
      '</svg>'
    );
  }

  let minVal = Math.min(...series);
  let maxVal = Math.max(...series);
  if (typeof opts.min === 'number' && Number.isFinite(opts.min)) minVal = Math.min(minVal, opts.min);
  if (typeof opts.max === 'number' && Number.isFinite(opts.max)) maxVal = Math.max(maxVal, opts.max);
  const span = maxVal - minVal;

  const usableW = w - pad * 2;
  const usableH = h - pad * 2;

  const coords = series.map((v, idx) => {
    const x = pad + (idx / (series.length - 1)) * usableW;
    const y = span === 0
      ? midY
      : (h - pad) - ((v - minVal) / span) * usableH;
    return [x, y];
  });

  const linePts = coords.map(([x, y]) => `${fmtCoord(x)},${fmtCoord(y)}`).join(' ');
  const firstX = fmtCoord(coords[0][0]);
  const lastX = fmtCoord(coords[coords.length - 1][0]);
  const lastY = fmtCoord(coords[coords.length - 1][1]);
  const baseY = fmtCoord(baselineY);
  const areaPts = `${firstX},${baseY} ${linePts} ${lastX},${baseY}`;

  return (
    `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${ariaLabel}">` +
    `<polygon points="${areaPts}" fill="${escapeAttr(stroke)}" fill-opacity="0.16" />` +
    `<polyline points="${linePts}" fill="none" stroke="${escapeAttr(stroke)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="3.4" fill="${escapeAttr(stroke)}" stroke="#0f172a" stroke-width="1.2" />` +
    '</svg>'
  );
}

function deltaColor(delta) {
  if (delta > 0) return '#4ade80';
  if (delta < 0) return '#f87171';
  return '#94a3b8';
}

function buildKindBadge(kind) {
  const normalized = String(kind || 'train').toLowerCase();
  const palette = KIND_BADGE_STYLES[normalized] || {
    color: '#cbd5e1',
    bg: 'rgba(148,163,184,0.14)',
    border: 'rgba(148,163,184,0.35)',
  };
  return el('span.small.mono', {
    text: normalized,
    style: {
      display: 'inline-block',
      padding: '1px 6px',
      borderRadius: '999px',
      fontSize: '10px',
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: '0.03em',
      color: palette.color,
      background: palette.bg,
      border: `1px solid ${palette.border}`,
      flexShrink: '0',
    },
  });
}

function buildHeadwayStatusBadge(bunched) {
  return el('span.small', {
    text: bunched ? 'Bunched' : 'Even',
    style: {
      display: 'inline-block',
      padding: '1px 6px',
      borderRadius: '999px',
      fontSize: '10px',
      fontWeight: '700',
      color: bunched ? '#f87171' : '#4ade80',
      background: bunched ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.14)',
      border: `1px solid ${bunched ? 'rgba(248,113,113,0.4)' : 'rgba(74,222,128,0.35)'}`,
    },
  });
}

/**
 * Open the draggable City Analytics & SVG Trend Charts window.
 * @param {import('../app.js').App} app
 */
export function openCityAnalyticsWindow(app) {
  app?.quickStart?.markStep?.('open_analytics');
  return app.wm.open('cityAnalytics', {
    title: 'City Analytics',
    width: 560,
    build(body) {
      const content = el('div');

      // Header strip with sample count badge and Auto-Space Bunched Lines action
      const topRow = el('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '8px',
          flexWrap: 'wrap',
        },
      });
      const periodBadge = el('span.small.mono', {
        style: {
          display: 'inline-block',
          padding: '3px 8px',
          borderRadius: '999px',
          fontWeight: '600',
          color: '#cbd5e1',
          background: 'rgba(15,23,42,0.55)',
          border: '1px solid rgba(148,163,184,0.32)',
        },
      });
      const autoSpaceBtn = el('button.btn.sm', {
        type: 'button',
        text: 'Auto-Space Bunched Lines',
        title: 'Automatically space bunched transit lines to reduce headway clustering',
        onclick: () => {
          const fn = app.game?.autoSpaceAllBunchedLines;
          if (typeof fn !== 'function') {
            app.toast?.('Auto-space bunched lines is unavailable', 'warn');
            return;
          }
          try {
            const res = fn.call(app.game);
            if (res && res.ok === false) {
              app.toast?.(res.error || 'Could not auto-space lines', 'warn');
            } else {
              const count = typeof res === 'number'
                ? res
                : (typeof res?.spaced === 'number' ? res.spaced : (typeof res?.count === 'number' ? res.count : null));
              const msg = count != null
                ? `Auto-spaced ${num(count)} bunched line${count === 1 ? '' : 's'}`
                : 'Auto-spaced bunched transit lines';
              app.toast?.(msg, 'good');
              app?.quickStart?.markStep?.('auto_space');
            }
            refresh();
          } catch (err) {
            app.toast?.(err?.message || 'Failed to auto-space bunched lines', 'warn');
          }
        },
      });
      const exportCsvBtn = el('button.btn.sm', {
        text: 'Export CSV',
        title: 'Download 60-month city telemetry history as CSV',
        onclick: () => {
          const csv = buildAnalyticsCsv(app.game?.state);
          downloadTextFile('transit-tycoon-analytics.csv', csv, 'text/csv;charset=utf-8');
          app.toast?.('Exported analytics CSV', 'good');
        },
      });
      const exportJsonBtn = el('button.btn.sm', {
        text: 'Export JSON',
        title: 'Download full city telemetry & headway report as JSON',
        onclick: () => {
          const report = buildAnalyticsJsonReport(app.game?.state);
          downloadTextFile('transit-tycoon-analytics.json', JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
          app.toast?.('Exported analytics JSON report', 'good');
        },
      });
      const actionGroup = el('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, autoSpaceBtn, exportCsvBtn, exportJsonBtn);
      topRow.append(periodBadge, actionGroup);
      content.append(topRow);

      // Summary KPI strip
      const summaryKpi = kvGrid(content, ['Population', 'Active Cars', 'Monthly Profit', 'History Window']);

      // Metric cards grid with inline SVG sparklines
      const cardsGrid = el('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '8px',
          marginTop: '6px',
        },
      });

      const cardRefs = METRIC_CARDS.map((metric, idx) => {
        const isWide = idx === METRIC_CARDS.length - 1 && METRIC_CARDS.length % 2 === 1;
        const card = el('div', {
          style: {
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'rgba(15,23,42,0.5)',
            border: '1px solid rgba(148,163,184,0.22)',
            gridColumn: isWide ? '1 / -1' : '',
          },
        });
        const header = el('div', {
          style: {
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '6px',
            marginBottom: '2px',
          },
        });
        const titleEl = el('span.small', {
          text: metric.label,
          style: { color: '#cbd5e1', fontWeight: '600' },
        });
        const deltaEl = el('span.small.mono', {
          style: { fontWeight: '600' },
        });
        header.append(titleEl, deltaEl);

        const valueEl = el('div.mono', {
          style: {
            fontSize: '15px',
            fontWeight: '700',
            color: '#f8fafc',
            marginBottom: '4px',
          },
        });
        const sparkWrap = el('div', {
          style: {
            width: '100%',
            overflow: 'hidden',
            lineHeight: '0',
          },
        });

        card.append(header, valueEl, sparkWrap);
        cardsGrid.append(card);
        return { metric, valueEl, deltaEl, sparkWrap };
      });

      const headwayContainer = el('div', {
        dataset: { section: 'lineHeadways' },
        style: {
          marginTop: '6px',
        },
      });

      content.append(
        heading('Trend Charts'),
        cardsGrid,
        heading('Line Health & Headway Inspector'),
        headwayContainer
      );
      body.append(content);

      const renderLineHeadways = () => {
        const lines = app.game?.getAllLineHeadways?.() || [];
        headwayContainer.textContent = '';

        if (!Array.isArray(lines) || lines.length === 0) {
          headwayContainer.append(
            el('div.small', {
              text: 'No active transit lines with scheduled stops yet.',
              style: {
                padding: '10px 12px',
                borderRadius: '6px',
                background: 'rgba(15,23,42,0.4)',
                border: '1px dashed rgba(148,163,184,0.25)',
                color: '#94a3b8',
                textAlign: 'center',
              },
            })
          );
          return;
        }

        const tableWrap = el('div', {
          style: {
            borderRadius: '6px',
            background: 'rgba(15,23,42,0.5)',
            border: '1px solid rgba(148,163,184,0.22)',
            overflow: 'hidden',
          },
        });
        const table = el('table', {
          style: {
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '12px',
          },
        });

        const thStyle = {
          textAlign: 'left',
          padding: '6px 8px',
          fontSize: '10px',
          fontWeight: '600',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: '#94a3b8',
          borderBottom: '1px solid rgba(148,163,184,0.2)',
          background: 'rgba(15,23,42,0.65)',
        };
        const thead = el('thead', null, el('tr', null,
          el('th', { text: 'Line', style: thStyle }),
          el('th', { text: 'Fleet', style: { ...thStyle, textAlign: 'right' } }),
          el('th', { text: 'Bunching', style: thStyle }),
          el('th', { text: 'Actions', style: { ...thStyle, textAlign: 'right' } })
        ));

        const tbody = el('tbody');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const lineLabel = line.label || line.lineKey || 'Transit Line';
          const ratioPct = Math.round((Number(line.bunchingRatio) || 0) * 100);
          const rowBorder = i < lines.length - 1 ? '1px solid rgba(148,163,184,0.14)' : 'none';
          const tdBase = {
            padding: '6px 8px',
            verticalAlign: 'middle',
            borderBottom: rowBorder,
          };

          const lineCell = el('td', { style: tdBase }, el('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              minWidth: '0',
            },
          },
            buildKindBadge(line.kind),
            el('span', {
              text: lineLabel,
              style: {
                color: '#f8fafc',
                fontWeight: '600',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            })
          ));

          const countCell = el('td.mono', {
            text: num(line.count ?? 0),
            style: {
              ...tdBase,
              textAlign: 'right',
              color: '#e2e8f0',
              fontWeight: '600',
            },
          });

          const headwayCell = el('td', { style: tdBase }, el('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            },
          },
            el('span.mono', {
              text: `${ratioPct}%`,
              style: {
                color: line.bunched ? '#fca5a5' : '#cbd5e1',
                fontWeight: '600',
                minWidth: '34px',
              },
            }),
            buildHeadwayStatusBadge(Boolean(line.bunched))
          ));

          const spaceBtn = el('button.btn.sm', {
            type: 'button',
            text: 'Space',
            title: `Auto-space vehicles on ${lineLabel}`,
            dataset: { action: 'space', lineKey: String(line.lineKey ?? '') },
            onclick: () => {
              const fn = app.game?.autoSpaceLine;
              if (typeof fn !== 'function') {
                app.toast?.('Line spacing is unavailable', 'warn');
                return;
              }
              try {
                const res = fn.call(app.game, line.lineKey);
                if (res && res.ok === false) {
                  app.toast?.(res.error || `Could not space ${lineLabel}`, 'warn');
                } else {
                  if (typeof res?.spaced === 'number') {
                    const msg = res.spaced > 0
                      ? `Spaced ${num(res.spaced)} vehicle${res.spaced === 1 ? '' : 's'} on ${lineLabel}`
                      : `${lineLabel} is already evenly spaced`;
                    app.toast?.(msg, 'good');
                  } else {
                    app.toast?.(`Auto-spaced ${lineLabel}`, 'good');
                  }
                  app?.quickStart?.markStep?.('auto_space');
                }
                refresh();
              } catch (err) {
                app.toast?.(err?.message || `Failed to space ${lineLabel}`, 'warn');
              }
            },
          });

          const followBtn = el('button.btn.sm', {
            type: 'button',
            text: 'Follow',
            title: `Center camera on lead vehicle of ${lineLabel}`,
            dataset: { action: 'follow', lineKey: String(line.lineKey ?? '') },
            onclick: () => {
              const vehicles = Array.isArray(app.game?.state?.vehicles) ? app.game.state.vehicles : [];
              const ids = Array.isArray(line.vehicleIds) ? line.vehicleIds : [];
              let lead = null;
              for (const vid of ids) {
                const match = vehicles.find((v) => v && v.id === vid);
                if (match) {
                  lead = match;
                  break;
                }
              }
              if (lead && typeof lead.tx === 'number' && typeof lead.ty === 'number') {
                app.renderer?.camera?.centerOn?.(lead.tx, lead.ty);
              } else {
                app.toast?.(`No active vehicle found for ${lineLabel}`, 'warn');
              }
            },
          });

          const actionsCell = el('td', { style: { ...tdBase, textAlign: 'right', whiteSpace: 'nowrap' } }, el('div', {
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            },
          }, spaceBtn, followBtn));

          tbody.append(el('tr', {
            dataset: { lineKey: String(line.lineKey ?? '') },
          }, lineCell, countCell, headwayCell, actionsCell));
        }

        table.append(thead, tbody);
        tableWrap.append(table);
        headwayContainer.append(tableWrap);
      };

      const refresh = () => {
        const state = app.game?.state;
        const hist = getCityAnalyticsHistory(state);
        const { samples, latest, prev, deltas } = hist;

        if (latest) {
          const dateLabel = latest.year ? `${monthName(latest.month)} ${latest.year}` : `Tick ${num(latest.tick)}`;
          setText(periodBadge, `Latest: ${dateLabel} · ${samples.length} sample${samples.length === 1 ? '' : 's'}`);
        } else {
          setText(periodBadge, 'Awaiting first monthly sample');
        }

        summaryKpi['Population'](latest ? num(latest.population) : '0');
        summaryKpi['Active Cars'](latest ? num(latest.activeCars) : '0');
        summaryKpi['Monthly Profit'](latest ? signedMoney(latest.profit) : money(0));
        summaryKpi['History Window'](`${samples.length} / ${MAX_HISTORY_MONTHS} mo`);

        for (const ref of cardRefs) {
          const { metric, valueEl, deltaEl, sparkWrap } = ref;
          const values = samples.map((s) => Number(s[metric.key] ?? 0));
          const latestVal = latest ? Number(latest[metric.key] ?? 0) : 0;
          const deltaVal = prev ? Number(deltas[metric.key] ?? 0) : 0;

          setText(valueEl, latest ? metric.formatValue(latestVal) : '—');
          if (prev) {
            setText(deltaEl, metric.formatDelta(deltaVal));
            deltaEl.style.color = deltaColor(deltaVal);
          } else {
            setText(deltaEl, '—');
            deltaEl.style.color = '#64748b';
          }

          const svgOpts = {
            color: metric.color,
            label: `${metric.label} trend`,
          };
          if (metric.fixedRange) {
            svgOpts.min = metric.fixedRange.min;
            svgOpts.max = metric.fixedRange.max;
          }
          sparkWrap.innerHTML = buildSparklineSvg(values, svgOpts);
        }

        renderLineHeadways();
      };

      refresh();
      return refresh;
    },
  });
}
