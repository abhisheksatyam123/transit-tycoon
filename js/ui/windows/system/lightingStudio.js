/**
 * Railhead Dispatch Lighting & Color Grading Studio Window.
 *
 * Lets players toggle automatic 24-hour time-of-day cycling, preview
 * Marco Bucci / Aladdin-inspired lighting moods, scrub the 24-hour clock,
 * and inspect the live 4-swatch split-tone color harmony strip.
 *
 * Styled strictly in Railhead Dispatch tokens:
 *   - Cast-iron charcoal base (#1c1a17), elevated panel (#23201c), inset (#181613), borders (#3a352e)
 *   - Drafting cream ink (#f3ede0), muted stone (#b5aa99)
 *   - Timetable brass (#e0a12b), signal vermilion (#d94826), signal green (#2e9b63)
 *   - Zero neon cyan, zero backdrop-filter.
 */
import { el, setText, clear } from '../../core/dom.js';
import { sampleTimeOfDayGrade, rgbToHex } from '../../../renderer/effects/timeOfDayGrade.js';
import { nightEmissiveFactor } from '../../../renderer/effects/colorGradePass.js';

/** Railhead Dispatch design tokens (zero neon cyan, zero backdrop-filter). */
const PALETTE = {
  bgBase: '#1c1a17',
  bgPanel: '#23201c',
  bgInset: '#181613',
  border: '#3a352e',
  ink: '#f3ede0',
  inkMuted: '#b5aa99',
  brass: '#e0a12b',
  vermilion: '#d94826',
  green: '#2e9b63',
};

/**
 * 7 selectable lighting presets (Auto 24h cycle + 6 Marco Bucci / Aladdin-inspired moods).
 * @type {Array<{id: string, label: string, hour: number|null, note: string}>}
 */
export const LIGHTING_PRESETS = [
  { id: 'auto', label: 'Auto', hour: null, note: '24h Cycle' },
  { id: 'dawn', label: 'Dawn', hour: 5.5, note: 'Apricot Key / Slate Shadow' },
  { id: 'morning', label: 'Morning', hour: 9.0, note: 'Cream Daylight / Cool Slate' },
  { id: 'midday', label: 'Midday', hour: 13.0, note: 'Neutral Foundation' },
  { id: 'golden_hour', label: 'Golden Hour', hour: 17.5, note: 'Amber Key / Cool Slate' },
  { id: 'blue_hour', label: 'Blue Hour', hour: 20.0, note: 'Cerulean Fill / Lantern Glow' },
  { id: 'deep_night', label: 'Deep Night', hour: 0.5, note: 'Indigo Shadow / Warm Firelight' },
];

/** Built-in fallback split-tone keyframes used when no external sampleGradeFn is wired yet. */
const FALLBACK_MOODS = [
  {
    id: 'deep_night',
    label: 'Deep Night',
    hour: 0.5,
    note: 'Indigo Shadow / Warm Firelight',
    coolShadow: '#192038',
    neutralBase: '#31394d',
    warmKeyLight: '#e68a3c',
    contextualWhite: '#a8b7d1',
    emissiveStrength: 1.0,
  },
  {
    id: 'dawn',
    label: 'Dawn',
    hour: 5.5,
    note: 'Apricot Key / Slate Shadow',
    coolShadow: '#3b475e',
    neutralBase: '#7a746e',
    warmKeyLight: '#f2a868',
    contextualWhite: '#f9e2c4',
    emissiveStrength: 0.35,
  },
  {
    id: 'morning',
    label: 'Morning',
    hour: 9.0,
    note: 'Cream Daylight / Cool Slate',
    coolShadow: '#5c6d82',
    neutralBase: '#9c978d',
    warmKeyLight: '#f6e5c0',
    contextualWhite: '#fbf6e8',
    emissiveStrength: 0.05,
  },
  {
    id: 'midday',
    label: 'Midday',
    hour: 13.0,
    note: 'Neutral Foundation',
    coolShadow: '#6a7685',
    neutralBase: '#a6a198',
    warmKeyLight: '#f5f1e6',
    contextualWhite: '#fdfbf7',
    emissiveStrength: 0.0,
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    hour: 17.5,
    note: 'Amber Key / Cool Slate',
    coolShadow: '#32425c',
    neutralBase: '#8c6f5a',
    warmKeyLight: '#f09438',
    contextualWhite: '#fce0b2',
    emissiveStrength: 0.45,
  },
  {
    id: 'blue_hour',
    label: 'Blue Hour',
    hour: 20.0,
    note: 'Cerulean Fill / Lantern Glow',
    coolShadow: '#223354',
    neutralBase: '#48566e',
    warmKeyLight: '#e89c4a',
    contextualWhite: '#c9d8eb',
    emissiveStrength: 0.8,
  },
];

const SWATCH_SLOTS = [
  { key: 'coolShadow', label: 'Cool Shadow' },
  { key: 'neutralBase', label: 'Neutral Base' },
  { key: 'warmKeyLight', label: 'Warm Key Light' },
  { key: 'contextualWhite', label: 'Contextual White' },
];

/**
 * Format a float hour (0..24) as crisp `HH:MM` (e.g. `5.5` -> `'05:30'`, `17.5` -> `'17:30'`).
 * Wraps cleanly modulo 24 so `24` formats as `'00:00'` and `23.999` never yields `'23:60'`.
 *
 * @param {number} hour
 * @returns {string}
 */
export function formatClockHour(hour) {
  const num = Number(hour);
  if (!Number.isFinite(num)) return '00:00';
  const wrapped = ((num % 24) + 24) % 24;
  const totalMinutes = Math.round(wrapped * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function circularHourDist(a, b) {
  const diff = Math.abs((((a - b) % 24) + 24) % 24);
  return Math.min(diff, 24 - diff);
}

function fallbackSampleGrade(hour) {
  const h = Number.isFinite(Number(hour)) ? (((Number(hour) % 24) + 24) % 24) : 13.0;
  let best = FALLBACK_MOODS[3];
  let bestDist = Infinity;
  for (const mood of FALLBACK_MOODS) {
    const d = circularHourDist(h, mood.hour);
    if (d < bestDist) {
      bestDist = d;
      best = mood;
    }
  }
  return {
    hour: h,
    moodId: best.id,
    moodLabel: best.label,
    note: best.note,
    coolShadow: best.coolShadow,
    neutralBase: best.neutralBase,
    warmKeyLight: best.warmKeyLight,
    contextualWhite: best.contextualWhite,
    emissiveStrength: best.emissiveStrength,
  };
}

function toHexColor(val) {
  if (typeof val === 'string' && val.length > 0) return val;
  if (Array.isArray(val) && val.length >= 3) return rgbToHex(val);
  return null;
}

function normalizeGrade(raw, hour) {
  const fb = fallbackSampleGrade(hour);
  if (!raw || typeof raw !== 'object') return fb;
  const swatches = raw.swatches && typeof raw.swatches === 'object' ? raw.swatches : {};
  const emissiveRaw =
    raw.emissiveStrength ??
    raw.emissive ??
    raw.emissiveGlow ??
    raw.nightGlow ??
    fb.emissiveStrength;
  const emissiveStrength = Math.max(0, Math.min(1, Number(emissiveRaw) || 0));

  return {
    hour: Number.isFinite(Number(raw.hour)) ? Number(raw.hour) : fb.hour,
    moodId: raw.phaseId || raw.moodId || raw.id || fb.moodId,
    moodLabel: raw.phaseLabel || raw.moodLabel || raw.label || raw.mood || raw.name || fb.moodLabel,
    note: raw.note || fb.note,
    coolShadow:
      toHexColor(raw.shadowRgb) ||
      raw.coolShadow ||
      raw.shadowHex ||
      raw.shadowColor ||
      swatches.coolShadow ||
      swatches.shadow ||
      fb.coolShadow,
    neutralBase:
      toHexColor(raw.neutralWashRgb) ||
      raw.neutralBase ||
      raw.neutralHex ||
      raw.neutralColor ||
      swatches.neutralBase ||
      swatches.neutral ||
      fb.neutralBase,
    warmKeyLight:
      toHexColor(raw.keyLightRgb) ||
      raw.warmKeyLight ||
      raw.keyHex ||
      raw.keyColor ||
      raw.warmKey ||
      swatches.warmKeyLight ||
      swatches.key ||
      fb.warmKeyLight,
    contextualWhite:
      toHexColor(raw.contextualWhiteRgb) ||
      raw.contextualWhite ||
      raw.whiteHex ||
      raw.whiteColor ||
      swatches.contextualWhite ||
      swatches.white ||
      fb.contextualWhite,
    emissiveStrength,
  };
}

function ensureOverlay(app) {
  if (!app.renderer) app.renderer = { overlay: {}, dirty: false };
  if (!app.renderer.overlay) app.renderer.overlay = {};
  return app.renderer.overlay;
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

function makePanel(extraStyle = {}) {
  return el('div', {
    style: {
      background: PALETTE.bgPanel,
      border: `1px solid ${PALETTE.border}`,
      borderRadius: '4px',
      padding: '10px 12px',
      marginBottom: '10px',
      color: PALETTE.ink,
      ...extraStyle,
    },
  });
}

/**
 * Open the draggable Railhead Dispatch Lighting & Color Grading Studio window (`lightingStudio`).
 *
 * @param {any} app
 * @param {{ sampleGradeFn?: (hour: number) => any }} [opts={}]
 */
export function openLightingStudio(app, opts = {}) {
  const hasCustomSampler = typeof opts.sampleGradeFn === 'function';
  const sampleGradeFn = hasCustomSampler ? opts.sampleGradeFn : sampleTimeOfDayGrade;

  return app.wm.open('lightingStudio', {
    title: 'Atmosphere & Color Grade',
    width: 440,
    build(body) {
      const overlay = ensureOverlay(app);
      if (overlay.colorGradeEnabled === undefined) overlay.colorGradeEnabled = true;
      if (overlay.timeOfDayOverride === undefined) overlay.timeOfDayOverride = null;

      const root = el('div', {
        dataset: { window: 'lightingStudio' },
        style: {
          background: PALETTE.bgBase,
          color: PALETTE.ink,
          padding: '10px',
          borderRadius: '4px',
          fontSize: '12px',
        },
      });

      // 1. Header bar: Color Grading Enable/Disable toggle + live status
      const toggleBtn = el('button', {
        type: 'button',
        dataset: { action: 'toggle-color-grade' },
        style: {
          padding: '5px 10px',
          borderRadius: '3px',
          cursor: 'pointer',
          fontSize: '11px',
          fontWeight: '700',
          letterSpacing: '0.04em',
        },
        onclick: () => {
          const ov = ensureOverlay(app);
          const currentlyEnabled = ov.colorGradeEnabled !== false;
          ov.colorGradeEnabled = !currentlyEnabled;
          app.renderer.dirty = true;
          refresh();
        },
      });

      const statusMeta = el('div', {
        dataset: { role: 'grade-status-meta' },
        style: {
          fontSize: '11px',
          color: PALETTE.inkMuted,
          marginTop: '2px',
        },
      });

      const headerPanel = makePanel({
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
      });
      headerPanel.appendChild(
        el(
          'div',
          {},
          el('div', {
            text: 'Split-Tone Color Grading',
            style: { fontSize: '12px', fontWeight: '700', color: PALETTE.ink },
          }),
          statusMeta,
        ),
      );
      headerPanel.appendChild(toggleBtn);
      root.appendChild(headerPanel);

      // 2. Clock Scrubber + Readout + Emissive Glow
      root.appendChild(makeSectionTitle('24-Hour Atmosphere Clock'));

      const clockReadout = el('span', {
        dataset: { role: 'clock-readout' },
        style: {
          fontSize: '18px',
          fontWeight: '700',
          fontFamily: 'monospace',
          color: PALETTE.brass,
        },
      });

      const moodReadout = el('span', {
        dataset: { role: 'mood-readout' },
        style: {
          fontSize: '12px',
          fontWeight: '700',
          color: PALETTE.ink,
        },
      });

      const emissiveReadout = el('span', {
        dataset: { role: 'emissive-readout' },
        style: {
          fontSize: '11px',
          fontWeight: '700',
          color: PALETTE.inkMuted,
        },
      });

      const clockSlider = el('input', {
        type: 'range',
        min: '0',
        max: '24',
        step: '0.25',
        value: '13',
        dataset: { role: 'clock-scrubber' },
        style: {
          width: '100%',
          margin: '8px 0 4px',
          accentColor: PALETTE.brass,
          cursor: 'pointer',
        },
        oninput: (e) => {
          const rawVal = e && e.target ? e.target.value : clockSlider.value;
          const nextHour = Number(rawVal);
          if (Number.isFinite(nextHour)) {
            const ov = ensureOverlay(app);
            ov.timeOfDayOverride = nextHour >= 24 ? 0 : Math.max(0, nextHour);
            app.renderer.dirty = true;
            refresh();
          }
        },
      });

      const clockPanel = makePanel();
      clockPanel.appendChild(
        el(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '8px',
            },
          },
          el(
            'div',
            { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
            clockReadout,
            moodReadout,
          ),
          emissiveReadout,
        ),
      );
      clockPanel.appendChild(clockSlider);
      clockPanel.appendChild(
        el(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '10px',
              color: PALETTE.inkMuted,
              fontFamily: 'monospace',
            },
          },
          el('span', { text: '00:00' }),
          el('span', { text: '06:00' }),
          el('span', { text: '12:00' }),
          el('span', { text: '18:00' }),
          el('span', { text: '24:00' }),
        ),
      );
      root.appendChild(clockPanel);

      // 3. Mood Presets Grid (all 7 LIGHTING_PRESETS)
      root.appendChild(makeSectionTitle('Lighting Mood Presets'));

      const presetGrid = el('div', {
        dataset: { role: 'preset-grid' },
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '6px',
          marginBottom: '10px',
        },
      });

      /** @type {Map<string, HTMLElement>} */
      const presetButtons = new Map();

      for (const preset of LIGHTING_PRESETS) {
        const timeTag = preset.hour === null ? 'AUTO' : formatClockHour(preset.hour);
        const btn = el(
          'button',
          {
            type: 'button',
            dataset: { presetId: preset.id, active: 'false' },
            style: {
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: '2px',
              padding: '7px 9px',
              borderRadius: '3px',
              background: PALETTE.bgPanel,
              color: PALETTE.ink,
              border: `1px solid ${PALETTE.border}`,
              cursor: 'pointer',
              textAlign: 'left',
              gridColumn: preset.id === 'auto' ? '1 / -1' : '',
            },
            onclick: () => {
              const ov = ensureOverlay(app);
              ov.timeOfDayOverride = preset.hour;
              app.renderer.dirty = true;
              refresh();
            },
          },
          el(
            'div',
            {
              style: {
                width: '100%',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
              },
            },
            el('span', {
              text: preset.label,
              style: { fontSize: '12px', fontWeight: '700' },
            }),
            el('span', {
              text: timeTag,
              style: { fontSize: '10px', fontFamily: 'monospace', opacity: '0.85' },
            }),
          ),
          el('div', {
            text: preset.note,
            style: { fontSize: '10px', color: PALETTE.inkMuted },
          }),
        );
        presetButtons.set(preset.id, btn);
        presetGrid.appendChild(btn);
      }
      root.appendChild(presetGrid);

      // 4. Live Bucci Split-Tone Swatch Strip
      root.appendChild(makeSectionTitle('Bucci Split-Tone Harmony Strip'));

      const swatchStrip = el('div', {
        dataset: { role: 'swatch-strip' },
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '6px',
          background: PALETTE.bgPanel,
          border: `1px solid ${PALETTE.border}`,
          borderRadius: '4px',
          padding: '8px',
        },
      });
      root.appendChild(swatchStrip);

      const resolveActiveGrade = (ov) => {
        const override = ov.timeOfDayOverride;
        const liveGrade = app.renderer && app.renderer.colorGrade ? app.renderer.colorGrade : null;
        const liveHour =
          liveGrade && Number.isFinite(Number(liveGrade.hour))
            ? Number(liveGrade.hour)
            : 13.0;
        const activeHour = override !== null && override !== undefined && Number.isFinite(Number(override))
          ? Number(override)
          : liveHour;

        if (typeof opts.sampleGradeFn === 'function') {
          return normalizeGrade(sampleGradeFn(activeHour), activeHour);
        }
        if (liveGrade && (override === null || override === undefined || circularHourDist(liveHour, activeHour) < 0.05)) {
          return normalizeGrade(liveGrade, activeHour);
        }
        return normalizeGrade(sampleGradeFn(activeHour), activeHour);
      };

      let lastSwatchSig = '';
      const renderSwatches = (grade) => {
        const sig = SWATCH_SLOTS.map((slot) => String(grade[slot.key] || PALETTE.bgInset)).join('|');
        if (sig === lastSwatchSig) return;
        lastSwatchSig = sig;
        clear(swatchStrip);
        for (const slot of SWATCH_SLOTS) {
          const hex = String(grade[slot.key] || PALETTE.bgInset);
          swatchStrip.appendChild(
            el(
              'div',
              {
                dataset: { swatchRole: slot.key },
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  background: PALETTE.bgInset,
                  border: `1px solid ${PALETTE.border}`,
                  borderRadius: '3px',
                  padding: '5px',
                },
              },
              el('div', {
                dataset: { role: 'swatch-chip' },
                style: {
                  width: '100%',
                  height: '28px',
                  borderRadius: '2px',
                  background: hex,
                  border: `1px solid ${PALETTE.border}`,
                },
              }),
              el('div', {
                text: slot.label,
                style: {
                  fontSize: '10px',
                  fontWeight: '600',
                  color: PALETTE.ink,
                  lineHeight: '1.2',
                },
              }),
              el('div', {
                text: hex.toUpperCase(),
                style: {
                  fontSize: '9px',
                  fontFamily: 'monospace',
                  color: PALETTE.inkMuted,
                },
              }),
            ),
          );
        }
      };

      const refresh = () => {
        const ov = ensureOverlay(app);
        const enabled = ov.colorGradeEnabled !== false;
        const override = ov.timeOfDayOverride;
        const isAuto = override === null || override === undefined;
        const grade = resolveActiveGrade(ov);

        // Toggle button
        setText(toggleBtn, enabled ? 'GRADING: ON' : 'GRADING: OFF');
        toggleBtn.dataset.enabled = enabled ? 'true' : 'false';
        toggleBtn.style.background = enabled ? PALETTE.green : PALETTE.vermilion;
        toggleBtn.style.color = PALETTE.ink;
        toggleBtn.style.border = `1px solid ${enabled ? PALETTE.green : PALETTE.vermilion}`;

        setText(
          statusMeta,
          enabled
            ? (isAuto ? 'Following automatic 24-hour cycle' : `Locked to ${formatClockHour(grade.hour)} preview`)
            : 'Color grading bypassed (neutral output)',
        );

        // Clock readout & scrubber
        setText(clockReadout, formatClockHour(grade.hour));
        setText(moodReadout, grade.moodLabel);
        const effectiveEmissive = !enabled
          ? 0
          : (hasCustomSampler ? grade.emissiveStrength : grade.emissiveStrength * nightEmissiveFactor(grade.hour));
        const emissivePct = Math.round(effectiveEmissive * 100);
        setText(emissiveReadout, `Emissive Glow ${emissivePct}%`);

        const sliderStr = String(Math.round(grade.hour * 4) / 4);
        clockSlider.value = sliderStr;
        clockSlider.setAttribute('value', sliderStr);

        // Preset buttons active highlight
        for (const preset of LIGHTING_PRESETS) {
          const btn = presetButtons.get(preset.id);
          if (!btn) continue;
          const isActive =
            preset.hour === null
              ? isAuto
              : !isAuto && circularHourDist(Number(override), preset.hour) < 0.2;
          btn.dataset.active = isActive ? 'true' : 'false';
          btn.style.background = isActive ? PALETTE.brass : PALETTE.bgPanel;
          btn.style.color = isActive ? PALETTE.bgBase : PALETTE.ink;
          btn.style.border = `1px solid ${isActive ? PALETTE.brass : PALETTE.border}`;
          const noteEl = btn.children[1];
          if (noteEl && noteEl.style) {
            noteEl.style.color = isActive ? PALETTE.bgInset : PALETTE.inkMuted;
          }
        }

        // 4-swatch split-tone strip
        renderSwatches(grade);
      };

      body.appendChild(root);
      refresh();
      return refresh;
    },
  });
}
