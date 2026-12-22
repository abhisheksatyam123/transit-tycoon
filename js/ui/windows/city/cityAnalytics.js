/**
 * City Analytics & SVG Trend Charts window (Round 20 Track 4 + Round 21 Track D):
 *  - Displays KPI cards and inline SVG sparklines for Treasury, City Happiness %,
 *    and Freight Delivered.
 *  - Displays secondary summary KPIs (Population, Monthly Profit, History Window).
 *  - Provides a one-click "Auto-Space Bunched Lines" button calling
 *    `app.game.autoSpaceAllBunchedLines?.()`.
 *  - Displays a Per-Line Headway & Fleet Health Inspector reading
 *    `app.game?.getAllLineHeadways?.() || []` with per-line Space and Follow actions.
 */
import { el, setText } from '../../core/dom.js';
import { money, signedMoney, num, monthName } from '../../core/format.js';
import { kvGrid, heading } from '../common.js';
import { buildAnalyticsCsv, buildAnalyticsJsonReport, downloadTextFile } from './analyticsExport.js';
import { MAX_HISTORY_MONTHS, getCityAnalyticsHistory } from '../../../simulation/city/cityAnalytics.js';
import { svgNode, CHART_PALETTE, escSvg } from '../../core/svgCharts.js';

const SPARKLINE_W = 220;
const SPARKLINE_H = 48;
const SPARKLINE_PAD = 5;

let _sparkGradSeq = 0;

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
      `<text x="${fmtCoord(w / 2)}" y="${fmtCoord(midY - 4)}" text-anchor="middle" fill="var(--ink-dim, #8f8679)" font-size="9" font-family="monospace">No data yet</text>` +
      '</svg>'
    );
  }

  const gradId = `ca-spark-grad-${++_sparkGradSeq}`;
  const defs =
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="${escapeAttr(stroke)}" stop-opacity="0.28" />` +
    `<stop offset="100%" stop-color="${escapeAttr(stroke)}" stop-opacity="0.02" />` +
    `</linearGradient></defs>`;
  const baseRule = `<line x1="${fmtCoord(pad)}" y1="${fmtCoord(baselineY)}" x2="${fmtCoord(w - pad)}" y2="${fmtCoord(baselineY)}" stroke="rgba(243,237,224,0.12)" stroke-width="1" />`;

  if (series.length === 1) {
    const x0 = fmtCoord(pad);
    const x1 = fmtCoord(w - pad);
    const y = fmtCoord(midY);
    const baseY = fmtCoord(baselineY);
    const linePts = `${x0},${y} ${x1},${y}`;
    const areaPts = `${x0},${baseY} ${linePts} ${x1},${baseY}`;
    return (
      `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${ariaLabel}">` +
      defs +
      baseRule +
      `<polygon points="${areaPts}" fill="url(#${gradId})" />` +
      `<polyline points="${linePts}" fill="none" stroke="${escapeAttr(stroke)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />` +
      `<circle cx="${x1}" cy="${y}" r="3.4" fill="${escapeAttr(stroke)}" stroke="var(--bg, #141311)" stroke-width="1.2" />` +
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
    defs +
    baseRule +
    `<polygon points="${areaPts}" fill="url(#${gradId})" />` +
    `<polyline points="${linePts}" fill="none" stroke="${escapeAttr(stroke)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="3.4" fill="${escapeAttr(stroke)}" stroke="var(--bg, #141311)" stroke-width="1.2" />` +
    '</svg>'
  );
}

/**
 * Render a mini 96x14 SVG vehicle-spacing strip visualizing headway distribution:
 * evenly spaced green markers when `bunchingRatio` is low vs. clustered amber/red
 * markers when bunched.
 *
 * @param {number} bunchingRatio 0..1
 * @param {number} vehicleCount number of vehicles on the line
 * @returns {string}
 */
export function buildHeadwaySpacingSvg(bunchingRatio = 0, vehicleCount = 0) {
  const w = 96;
  const h = 14;
  const padX = 8;
  const usableW = w - padX * 2;
  const cy = h / 2;

  const rawRatio = Number(bunchingRatio);
  const ratio = Number.isFinite(rawRatio) ? Math.max(0, Math.min(1, rawRatio)) : 0;
  const rawCount = Number(vehicleCount);
  const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
  const n = Math.min(count, 8);

  const markerColor = ratio >= 0.5
    ? CHART_PALETTE.bad
    : (ratio >= 0.25 ? CHART_PALETTE.warn : CHART_PALETTE.good);

  let body = `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="3" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + `<line x1="${padX}" y1="${cy}" x2="${w - padX}" y2="${cy}" stroke="${CHART_PALETTE.border}" stroke-width="1.4" stroke-linecap="round"${n === 0 ? ' stroke-dasharray="3 2"' : ''}/>`;

  if (n === 1) {
    body += `<circle cx="${(w / 2).toFixed(1)}" cy="${cy}" r="3" fill="${markerColor}" stroke="${CHART_PALETTE.bg}" stroke-width="0.9"/>`;
  } else if (n >= 2) {
    const clusterStart = padX + usableW * 0.22;
    const clusterStep = Math.min(3.5, (usableW * 0.22) / Math.max(1, n - 1));
    for (let i = 0; i < n; i++) {
      const evenX = padX + (i / (n - 1)) * usableW;
      const clusterX = clusterStart + i * clusterStep;
      const x = Math.max(padX, Math.min(w - padX, evenX * (1 - ratio) + clusterX * ratio));
      body += `<circle cx="${x.toFixed(1)}" cy="${cy}" r="3" fill="${markerColor}" stroke="${CHART_PALETTE.bg}" stroke-width="0.9"/>`;
    }
  }

  const aria = `Headway spacing: ${count} vehicle${count === 1 ? '' : 's'}, ${Math.round(ratio * 100)}% bunching`;
  return `<svg class="ui-svg-headway" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escSvg(aria)}" xmlns="http://www.w3.org/2000/svg">`
    + body
    + `</svg>`;
}

function deltaColor(delta) {
  if (delta > 0) return 'var(--good, #45c480)';
  if (delta < 0) return 'var(--bad, #f06e50)';
  return 'var(--ink-muted, #a69d8f)';
}

function buildKindBadge(kind) {
  const normalized = String(kind || 'train').toLowerCase();
  return el('span.small.mono.ca-badge.ca-badge-kind', {
    text: normalized,
    dataset: { kind: normalized },
  });
}

function buildHeadwayStatusBadge(bunched) {
  return el(`span.small.ca-badge.ca-badge-status.${bunched ? 'is-bunched' : 'is-even'}`, {
    text: bunched ? 'Bunched' : 'Even',
  });
}

/**
 * Open the draggable City Analytics & SVG Trend Charts window.
 * @param {import('../../core/app.js').App} app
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
      const periodBadge = el('span.small.mono.ca-badge.ca-badge-period');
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
          downloadTextFile('singularity-analytics.csv', csv, 'text/csv;charset=utf-8');
          app.toast?.('Exported analytics CSV', 'good');
        },
      });
      const exportJsonBtn = el('button.btn.sm', {
        text: 'Export JSON',
        title: 'Download full city telemetry & headway report as JSON',
        onclick: () => {
          const report = buildAnalyticsJsonReport(app.game?.state);
          downloadTextFile('singularity-analytics.json', JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
          app.toast?.('Exported analytics JSON report', 'good');
        },
      });
      const actionGroup = el('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, autoSpaceBtn, exportCsvBtn, exportJsonBtn);
      topRow.append(periodBadge, actionGroup);
      content.append(topRow);

      // Summary KPI strip
      const summaryKpi = kvGrid(content, ['Population', 'Monthly Profit', 'History Window']);

      // Conditional Republic & Age VI telemetry strip (hidden when no mode-specific snapshot fields exist)
      const modeMetricsRow = el('div', {
        dataset: { section: 'modeMetrics' },
        style: {
          display: 'none',
          flexWrap: 'wrap',
          gap: '6px',
          marginTop: '6px',
        },
      });
      content.append(modeMetricsRow);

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
        const card = el(isWide ? 'div.ca-card.is-wide' : 'div.ca-card');
        const header = el('div.ca-card-head');
        const titleEl = el('span.small.ca-card-title', { text: metric.label });
        const deltaEl = el('span.small.mono.ca-card-delta');
        header.append(titleEl, deltaEl);

        const valueEl = el('div.mono.ca-card-value');
        const sparkWrap = el('div.ca-spark-wrap');

        card.append(header, valueEl, sparkWrap);
        cardsGrid.append(card);
        return { metric, valueEl, deltaEl, sparkWrap, lastSparkSig: null };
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

      let lastHeadwaySig = null;
      let lastModeSig = null;
      const AGE_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

      const renderModeMetrics = (latest) => {
        const items = [];
        if (latest && typeof latest.hardCurrency === 'number') {
          items.push({ key: 'hardCurrency', label: 'Hard Currency', value: money(latest.hardCurrency), accent: 'var(--accent, #e0a12b)' });
        }
        if (latest && typeof latest.needs === 'number') {
          items.push({ key: 'needs', label: 'Citizen Needs', value: `${Math.round(latest.needs)}%`, accent: latest.needs >= 70 ? 'var(--good, #45c480)' : 'var(--warn, #ebb243)' });
        }
        if (latest && typeof latest.dailyRp === 'number') {
          items.push({ key: 'dailyRp', label: 'Research', value: `+${num(latest.dailyRp)} RP/d`, accent: 'var(--age6-cyan-bright, #22d3ee)' });
        }
        if (latest && typeof latest.techAgeIndex === 'number') {
          const roman = AGE_ROMAN[latest.techAgeIndex] || String(latest.techAgeIndex + 1);
          const isAge6 = latest.techAgeIndex >= 5;
          items.push({ key: 'techAgeIndex', label: 'Tech Age', value: `Age ${roman}`, accent: isAge6 ? 'var(--age6-cyan-bright, #22d3ee)' : 'var(--accent, #e0a12b)' });
        }
        const sig = items.map((it) => `${it.key}:${it.value}:${it.accent}`).join('|');
        if (sig === lastModeSig) return;
        lastModeSig = sig;
        modeMetricsRow.textContent = '';
        if (items.length === 0) {
          modeMetricsRow.style.display = 'none';
          return;
        }
        modeMetricsRow.style.display = 'flex';
        for (const it of items) {
          modeMetricsRow.append(
            el('div.small.mono', {
              dataset: { metric: it.key },
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 8px',
                borderRadius: '4px',
                background: 'var(--surface-well, #161513)',
                border: '1px solid var(--border-strong, #464037)',
                color: 'var(--ink, #f3ede0)',
              },
            },
              el('span', { text: it.label, style: { color: 'var(--ink-muted, #a69d8f)' } }),
              el('span', { text: it.value, style: { fontWeight: '700', color: it.accent } })
            )
          );
        }
      };

      const renderLineHeadways = () => {
        const lines = app.game?.getAllLineHeadways?.() || [];
        const sig = Array.isArray(lines) && lines.length > 0
          ? lines.map((l) => [
              l.lineKey ?? '',
              l.kind ?? '',
              l.label ?? '',
              l.count ?? 0,
              Math.round((Number(l.bunchingRatio) || 0) * 100),
              l.bunched ? 1 : 0,
              Array.isArray(l.vehicleIds) ? l.vehicleIds.join(',') : '',
            ].join('')).join('')
          : 'EMPTY';
        if (sig === lastHeadwaySig) return;
        lastHeadwaySig = sig;
        headwayContainer.textContent = '';

        if (!Array.isArray(lines) || lines.length === 0) {
          headwayContainer.append(
            el('div.small', {
              text: 'No active transit lines with scheduled stops yet.',
              style: {
                padding: '10px 12px',
                borderRadius: '6px',
                background: 'var(--surface-well, #161513)',
                border: '1px dashed var(--border-strong, #464037)',
                color: 'var(--ink-muted, #a69d8f)',
                textAlign: 'center',
              },
            })
          );
          return;
        }

        const tableWrap = el('div', {
          style: {
            borderRadius: '6px',
            background: 'var(--panel-elev, #211f1b)',
            border: '1px solid var(--border-strong, #464037)',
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
          color: 'var(--ink-muted, #a69d8f)',
          borderBottom: '1px solid var(--border-strong, #464037)',
          background: 'var(--surface-well, #161513)',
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
          const rowBorder = i < lines.length - 1 ? '1px solid var(--border-hairline, rgba(243,237,224,0.09))' : 'none';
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
                color: 'var(--ink, #f3ede0)',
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
              color: 'var(--ink, #f3ede0)',
              fontWeight: '600',
            },
          });

          const headwayStrip = svgNode(
            buildHeadwaySpacingSvg(line.bunchingRatio, line.count),
            'ui-diagram-box',
          );
          headwayStrip.dataset.role = 'headway-spacing-svg';

          const headwayCell = el('td', { style: tdBase }, el('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            },
          },
            headwayStrip,
            el('span.mono', {
              text: `${ratioPct}%`,
              style: {
                color: line.bunched ? 'var(--bad, #f06e50)' : 'var(--ink, #f3ede0)',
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
        summaryKpi['Monthly Profit'](latest ? signedMoney(latest.profit) : money(0));
        summaryKpi['History Window'](`${samples.length} / ${MAX_HISTORY_MONTHS} mo`);
        renderModeMetrics(latest);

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
            deltaEl.style.color = 'var(--ink-dim, #8f8679)';
          }

          const sparkSig = values.join(',');
          if (sparkSig !== ref.lastSparkSig) {
            ref.lastSparkSig = sparkSig;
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
        }

        renderLineHeadways();
      };

      refresh();
      return refresh;
    },
  });
}
