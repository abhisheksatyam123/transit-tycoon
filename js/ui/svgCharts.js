/**
 * Shared pure-code SVG chart, gauge, and diagram primitives for Transit Tycoon UI.
 * Zero external dependencies, crisp at any DPR, styled in the Railhead Dispatch palette.
 */

export const CHART_PALETTE = Object.freeze({
  bg: '#1c1a17',
  track: '#2b2722',
  border: '#3f3830',
  text: '#e6dfd1',
  muted: '#9b9182',
  good: '#4ade80',
  warn: '#f59e0b',
  bad: '#f87171',
  info: '#60a5fa',
  accent: '#e0a12b',
  purple: '#c084fc',
  teal: '#2dd4bf',
});

/** Escape text for safe SVG inclusion. */
export function escSvg(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Clamp a finite number into [lo, hi]. */
function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

/**
 * Wrap an SVG string in a lightweight DOM element.
 * @param {string} svg
 * @param {string} [className]
 * @param {string} [tag='span']
 * @returns {HTMLElement}
 */
export function svgNode(svg, className = 'ui-diagram-box', tag = 'span') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.innerHTML = svg;
  return el;
}

/**
 * Resolve thresholded status color for a 0..1 ratio.
 * By default higher is better (good >= 0.7, warn >= 0.4, bad < 0.4).
 * With `invert: true`, higher is worse (e.g. debt utilization or cargo pressure).
 */
export function thresholdColor(frac, { warnAt = 0.65, dangerAt = 0.35, invert = false } = {}) {
  const f = clamp(frac, 0, 1);
  if (invert) {
    if (f >= dangerAt) return CHART_PALETTE.bad;
    if (f >= warnAt) return CHART_PALETTE.warn;
    return CHART_PALETTE.good;
  }
  if (f <= dangerAt) return CHART_PALETTE.bad;
  if (f <= warnAt) return CHART_PALETTE.warn;
  return CHART_PALETTE.good;
}

/**
 * Compact horizontal gauge bar with optional threshold marker tick.
 */
export function gaugeBarSvg({
  value = 0,
  max = 100,
  width = 120,
  height = 10,
  color = null,
  warnAt = 0.65,
  dangerAt = 0.35,
  invertThresholds = false,
  markerAt = null,
  ariaLabel = '',
} = {}) {
  const safeMax = max > 0 ? max : 1;
  const frac = clamp(value / safeMax, 0, 1);
  const fillColor = color || thresholdColor(frac, { warnAt, dangerAt, invert: invertThresholds });
  const r = Math.min(4, height / 2);
  const fillW = Math.round(frac * width * 10) / 10;
  const markerX = markerAt != null ? clamp(markerAt / safeMax, 0, 1) * width : null;
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-gauge" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${height}" rx="${r}" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + (fillW > 0 ? `<rect x="0" y="0" width="${fillW}" height="${height}" rx="${r}" fill="${escSvg(fillColor)}"/>` : '')
    + (markerX != null ? `<line x1="${markerX.toFixed(1)}" y1="0" x2="${markerX.toFixed(1)}" y2="${height}" stroke="${CHART_PALETTE.text}" stroke-width="1.2" opacity="0.85"/>` : '')
    + `</svg>`;
}

/**
 * Multi-segment horizontal stacked bar.
 * @param {{ segments: { label?: string, value: number, color: string }[], width?: number, height?: number, total?: number, ariaLabel?: string }} opts
 */
export function stackedBarSvg({
  segments = [],
  width = 180,
  height = 12,
  total = null,
  ariaLabel = '',
} = {}) {
  const clean = segments.filter((s) => s && Number(s.value) > 0);
  const sum = clean.reduce((acc, s) => acc + Number(s.value), 0);
  const denom = total != null && total > 0 ? Math.max(total, sum) : (sum > 0 ? sum : 1);
  const r = Math.min(4, height / 2);
  const clipId = `sb_${Math.abs((width * 31 + height * 17 + clean.length * 13 + Math.round(sum)) | 0)}`;
  let x = 0;
  let rects = '';
  for (const seg of clean) {
    const w = (Number(seg.value) / denom) * width;
    if (w <= 0.05) continue;
    const title = seg.label ? `<title>${escSvg(seg.label)}: ${escSvg(seg.value)}</title>` : '';
    rects += `<rect x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${height}" fill="${escSvg(seg.color)}">${title}</rect>`;
    x += w;
  }
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-stacked" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${width}" height="${height}" rx="${r}"/></clipPath></defs>`
    + `<rect x="0" y="0" width="${width}" height="${height}" rx="${r}" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + `<g clip-path="url(#${clipId})">${rects}</g>`
    + `</svg>`;
}

/**
 * Bipolar +/- bar centered on 0 (for net daily flow, migration, profit delta).
 */
export function bipolarBarSvg({
  value = 0,
  maxAbs = 10,
  width = 84,
  height = 10,
  posColor = CHART_PALETTE.good,
  negColor = CHART_PALETTE.bad,
  ariaLabel = '',
} = {}) {
  const half = width / 2;
  const safeMax = maxAbs > 0 ? maxAbs : 1;
  const frac = clamp(value / safeMax, -1, 1);
  const barW = Math.abs(frac) * (half - 2);
  const x = frac >= 0 ? half : half - barW;
  const col = frac >= 0 ? posColor : negColor;
  const r = Math.min(3, height / 2);
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-bipolar" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${height}" rx="${r}" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + (barW > 0.3 ? `<rect x="${x.toFixed(1)}" y="1" width="${barW.toFixed(1)}" height="${Math.max(1, height - 2)}" rx="1.5" fill="${escSvg(col)}"/>` : '')
    + `<line x1="${half.toFixed(1)}" y1="0" x2="${half.toFixed(1)}" y2="${height}" stroke="${CHART_PALETTE.muted}" stroke-width="1"/>`
    + `</svg>`;
}

/**
 * Compact vertical diverging or positive bar chart (for Finances / Budget net cashflow).
 * @param {{ bars: { label?: string, value: number, color?: string }[], width?: number, height?: number, posColor?: string, negColor?: string, ariaLabel?: string }} opts
 */
export function miniBarChartSvg({
  bars = [],
  width = 240,
  height = 56,
  posColor = CHART_PALETTE.good,
  negColor = CHART_PALETTE.bad,
  ariaLabel = '',
} = {}) {
  const padX = 4;
  const padY = 6;
  const plotW = Math.max(10, width - padX * 2);
  const plotH = Math.max(10, height - padY * 2);
  const vals = bars.map((b) => Number(b?.value) || 0);
  const minV = Math.min(0, ...vals);
  const maxV = Math.max(0, ...vals);
  const span = maxV - minV || 1;
  const zeroY = padY + (maxV / span) * plotH;
  const n = Math.max(1, bars.length);
  const gap = n > 8 ? 2 : 4;
  const bw = Math.max(3, (plotW - gap * (n - 1)) / n);
  let body = `<line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${width - padX}" y2="${zeroY.toFixed(1)}" stroke="${CHART_PALETTE.border}" stroke-width="1"/>`;
  for (let i = 0; i < bars.length; i++) {
    const v = vals[i];
    const x = padX + i * (bw + gap);
    const h = Math.max(1.5, (Math.abs(v) / span) * plotH);
    const y = v >= 0 ? zeroY - h : zeroY;
    const col = bars[i]?.color || (v >= 0 ? posColor : negColor);
    const title = bars[i]?.label ? `<title>${escSvg(bars[i].label)}: ${escSvg(v)}</title>` : '';
    body += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${escSvg(col)}">${title}</rect>`;
  }
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-barchart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${height}" rx="4" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + body + `</svg>`;
}

/**
 * Compact circular ring gauge (0..1) for municipal services, happiness, research, power.
 */
export function radialGaugeSvg({
  frac = 0,
  size = 36,
  strokeWidth = 4,
  color = null,
  label = '',
  ariaLabel = '',
} = {}) {
  const f = clamp(frac, 0, 1);
  const c = size / 2;
  const r = Math.max(4, c - strokeWidth);
  const circ = 2 * Math.PI * r;
  const dash = f * circ;
  const stroke = color || thresholdColor(f);
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-radial" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="${CHART_PALETTE.track}" stroke-width="${strokeWidth}"/>`
    + `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="${escSvg(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${c} ${c})"/>`
    + (label ? `<text x="${c}" y="${(c + 3).toFixed(1)}" text-anchor="middle" font-size="${Math.max(8, Math.round(size * 0.27))}" font-weight="700" fill="${CHART_PALETTE.text}">${escSvg(label)}</text>` : '')
    + `</svg>`;
}

/**
 * Reusable inline sparkline SVG.
 */
export function sparklineSvg(values = [], {
  width = 110,
  height = 28,
  color = CHART_PALETTE.accent,
  fill = true,
  ariaLabel = '',
} = {}) {
  const nums = (values || []).map(Number).filter(Number.isFinite);
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  if (nums.length < 2) {
    return `<svg class="ui-svg-sparkline" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg"><line x1="2" y1="${height / 2}" x2="${width - 2}" y2="${height / 2}" stroke="${CHART_PALETTE.border}" stroke-dasharray="2 2"/></svg>`;
  }
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const pad = 2.5;
  const pts = nums.map((v, i) => {
    const x = pad + (i / (nums.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = fill
    ? `<polygon points="${pad.toFixed(1)},${(height - pad).toFixed(1)} ${pts.join(' ')} ${(width - pad).toFixed(1)},${(height - pad).toFixed(1)}" fill="${escSvg(color)}" opacity="0.16"/>`
    : '';
  const last = pts[pts.length - 1].split(',');
  return `<svg class="ui-svg-sparkline" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + area
    + `<polyline points="${pts.join(' ')}" fill="none" stroke="${escSvg(color)}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${last[0]}" cy="${last[1]}" r="2.2" fill="${escSvg(color)}"/>`
    + `</svg>`;
}

/**
 * Proportional 3-column flow/Sankey diagram: Left Producers -> Center Storage -> Right Consumers.
 * @param {{
 *   leftNodes?: { label: string, rate: number, status?: 'good'|'warn'|'bad'|'info' }[],
 *   centerNode?: { label: string, stock?: number, cap?: number, fillRatio?: number, status?: 'good'|'warn'|'bad'|'info' },
 *   rightNodes?: { label: string, rate: number, status?: 'good'|'warn'|'bad'|'info' }[],
 *   width?: number,
 *   height?: number,
 *   ariaLabel?: string
 * }} opts
 */
export function flowRibbonSvg({
  leftNodes = [],
  centerNode = { label: 'Stock', stock: 0, cap: 0, fillRatio: 0, status: 'info' },
  rightNodes = [],
  width = 460,
  height = 128,
  ariaLabel = 'Supply flow diagram',
} = {}) {
  const statusCol = (st) => CHART_PALETTE[st] || CHART_PALETTE.info;
  const maxRows = Math.max(1, leftNodes.length, rightNodes.length);
  const h = Math.max(height, maxRows * 26 + 24);
  const colW = 124;
  const leftX = 8;
  const midX = Math.round((width - colW) / 2);
  const rightX = width - colW - 8;
  const maxRate = Math.max(
    1,
    ...leftNodes.map((n) => Math.abs(Number(n.rate) || 0)),
    ...rightNodes.map((n) => Math.abs(Number(n.rate) || 0)),
  );

  const midH = Math.min(72, Math.max(46, h - 28));
  const midY = Math.round((h - midH) / 2);
  const midCenterY = midY + midH / 2;

  let ribbons = '';
  let nodes = '';

  const drawSide = (list, side) => {
    const isLeft = side === 'left';
    const x = isLeft ? leftX : rightX;
    const count = list.length;
    if (!count) {
      const ey = Math.round(h / 2 - 11);
      nodes += `<rect x="${x}" y="${ey}" width="${colW}" height="22" rx="4" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-dasharray="3 2"/>`
        + `<text x="${x + colW / 2}" y="${ey + 14}" text-anchor="middle" font-size="10" fill="${CHART_PALETTE.muted}">${isLeft ? 'No producers' : 'No consumers'}</text>`;
      return;
    }
    const step = (h - 16) / count;
    for (let i = 0; i < count; i++) {
      const n = list[i];
      const ny = Math.round(8 + i * step + (step - 22) / 2);
      const cy = ny + 11;
      const col = statusCol(n.status);
      const rate = Math.abs(Number(n.rate) || 0);
      const sw = 1.8 + (rate / maxRate) * 6.2;
      const x1 = isLeft ? x + colW : midX + colW;
      const y1 = isLeft ? cy : midCenterY + ((i - (count - 1) / 2) * Math.min(10, (midH - 14) / Math.max(1, count)));
      const x2 = isLeft ? midX : x;
      const y2 = isLeft ? midCenterY + ((i - (count - 1) / 2) * Math.min(10, (midH - 14) / Math.max(1, count))) : cy;
      const cx1 = x1 + (x2 - x1) * 0.48;
      const cx2 = x2 - (x2 - x1) * 0.48;
      ribbons += `<path d="M ${x1} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${y1.toFixed(1)}, ${cx2.toFixed(1)} ${y2.toFixed(1)}, ${x2} ${y2.toFixed(1)}" fill="none" stroke="${escSvg(col)}" stroke-width="${sw.toFixed(1)}" opacity="0.52"/>`;
      const shortLabel = String(n.label || '').length > 15 ? String(n.label).slice(0, 14) + '…' : String(n.label || '');
      const rateTxt = rate > 0 ? `${isLeft ? '+' : '-'}${Math.round(rate * 10) / 10}/d` : '0/d';
      nodes += `<g><rect x="${x}" y="${ny}" width="${colW}" height="22" rx="4" fill="${CHART_PALETTE.bg}" stroke="${escSvg(col)}" stroke-width="1"/>`
        + `<text x="${x + 6}" y="${ny + 14}" font-size="9.5" fill="${CHART_PALETTE.text}">${escSvg(shortLabel)}</text>`
        + `<text x="${x + colW - 5}" y="${ny + 14}" text-anchor="end" font-size="9" font-weight="700" fill="${escSvg(col)}">${escSvg(rateTxt)}</text>`
        + `<title>${escSvg(n.label)} (${escSvg(rateTxt)})</title></g>`;
    }
  };

  drawSide(leftNodes, 'left');
  drawSide(rightNodes, 'right');

  const fillFrac = clamp(centerNode.fillRatio ?? (centerNode.cap > 0 ? (centerNode.stock || 0) / centerNode.cap : 0), 0, 1);
  const midCol = statusCol(centerNode.status || (fillFrac >= 0.9 ? 'warn' : fillFrac <= 0.15 ? 'bad' : 'good'));
  const fillW = Math.round(fillFrac * (colW - 12));
  const midLabel = String(centerNode.label || 'Storage').slice(0, 16);
  const stockTxt = centerNode.cap > 0
    ? `${Math.round(centerNode.stock || 0)} / ${Math.round(centerNode.cap)}`
    : `${Math.round(centerNode.stock || 0)} units`;

  nodes += `<g><rect x="${midX}" y="${midY}" width="${colW}" height="${midH}" rx="6" fill="${CHART_PALETTE.bg}" stroke="${escSvg(midCol)}" stroke-width="1.4"/>`
    + `<text x="${midX + colW / 2}" y="${midY + 16}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${CHART_PALETTE.text}">${escSvg(midLabel)}</text>`
    + `<text x="${midX + colW / 2}" y="${midY + 30}" text-anchor="middle" font-size="9.5" fill="${CHART_PALETTE.muted}">${escSvg(stockTxt)}</text>`
    + `<rect x="${midX + 6}" y="${midY + midH - 14}" width="${colW - 12}" height="7" rx="3.5" fill="${CHART_PALETTE.track}"/>`
    + (fillW > 0 ? `<rect x="${midX + 6}" y="${midY + midH - 14}" width="${fillW}" height="7" rx="3.5" fill="${escSvg(midCol)}"/>` : '')
    + `</g>`;

  return `<svg class="ui-svg-flow" viewBox="0 0 ${width} ${h}" width="100%" height="${h}" role="img" aria-label="${escSvg(ariaLabel)}" xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${h}" rx="6" fill="#171512" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + ribbons + nodes + `</svg>`;
}

/**
 * Compact City Tax Rate vs. Happiness/Evasion curve indicator (0%..20%, marking 6% neutral & 12% evasion).
 */
export function taxCurveSvg({ taxRate = 6, width = 180, height = 40 } = {}) {
  const rate = clamp(taxRate, 0, 20);
  const xOf = (r) => 8 + (r / 20) * (width - 16);
  const yOf = (r) => {
    // Happiness/collection efficiency curve: peaks gently at 0-6%, tapers 6-12%, drops sharply >12% (evasion)
    if (r <= 6) return 10 + (r / 6) * 4;
    if (r <= 12) return 14 + ((r - 6) / 6) * 8;
    return 22 + ((r - 12) / 8) * 12;
  };
  const x6 = xOf(6);
  const x12 = xOf(12);
  const curX = xOf(rate);
  const curY = yOf(rate);
  const curCol = rate > 12 ? CHART_PALETTE.bad : rate > 6 ? CHART_PALETTE.warn : CHART_PALETTE.good;
  return `<svg class="ui-svg-taxcurve" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Tax rate ${rate.toFixed(0)}%" xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${height}" rx="4" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + `<rect x="${x12.toFixed(1)}" y="1" width="${(width - x12 - 1).toFixed(1)}" height="${height - 2}" fill="${CHART_PALETTE.bad}" opacity="0.1"/>`
    + `<line x1="${x6.toFixed(1)}" y1="4" x2="${x6.toFixed(1)}" y2="${height - 4}" stroke="${CHART_PALETTE.good}" stroke-dasharray="2 2" opacity="0.65"/>`
    + `<line x1="${x12.toFixed(1)}" y1="4" x2="${x12.toFixed(1)}" y2="${height - 4}" stroke="${CHART_PALETTE.bad}" stroke-dasharray="2 2" opacity="0.75"/>`
    + `<path d="M ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)} L ${x6.toFixed(1)} ${yOf(6).toFixed(1)} L ${x12.toFixed(1)} ${yOf(12).toFixed(1)} L ${xOf(20).toFixed(1)} ${yOf(20).toFixed(1)}" fill="none" stroke="${CHART_PALETTE.accent}" stroke-width="1.6"/>`
    + `<circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="3.4" fill="${curCol}" stroke="#141210" stroke-width="1"/>`
    + `<text x="${(x6 + 2).toFixed(1)}" y="${height - 4}" font-size="8" fill="${CHART_PALETTE.muted}">6%</text>`
    + `<text x="${(x12 + 2).toFixed(1)}" y="${height - 4}" font-size="8" fill="${CHART_PALETTE.bad}">12% evasion</text>`
    + `</svg>`;
}
