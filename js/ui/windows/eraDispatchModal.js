/**
 * Era I–VI Milestone Broadsheet Modal (Wave 19B / Wave 20 CSS cohesion).
 *
 * Railhead Dispatch v2 styled broadsheet card shown on `ageUp` events, featuring the era's
 * masthead, headline, narrative voice, world shift summary, a special Age V automatic town
 * evolution callout, and a "View Tech Tree" CTA. Pure UI — never mutates game state directly.
 */
import { el } from '../dom.js';
import { TECH_AGES, TECH_AGE_BY_ID } from '../../config/techTree.js';

/** @type {null | { close: () => void }} */
let activeModal = null;

/** True when an Era Dispatch modal is currently open. */
export function isEraDispatchModalOpen() {
  return activeModal !== null;
}

/** Close any currently open Era Dispatch modal. */
export function closeEraDispatchModal() {
  if (activeModal) {
    activeModal.close();
    activeModal = null;
  }
}

/** Convert an 8-bit sRGB channel (0..255) to WCAG linear luminance component. */
function srgbToLinear(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/**
 * Compute luminance-aware foreground text color (`#ffffff` vs `#161411`) for a hex badge accent.
 * Ensures crisp readability on dark accents (e.g. `#6b5ce7`, `#3b82b8`) and warm bright accents.
 * @param {string} hex
 * @returns {'#ffffff'|'#161411'}
 */
export function contrastTextForHex(hex) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  let r;
  let g;
  let b;
  if (raw.length === 3) {
    r = parseInt(raw[0] + raw[0], 16);
    g = parseInt(raw[1] + raw[1], 16);
    b = parseInt(raw[2] + raw[2], 16);
  } else if (raw.length === 6) {
    r = parseInt(raw.slice(0, 2), 16);
    g = parseInt(raw.slice(2, 4), 16);
    b = parseInt(raw.slice(4, 6), 16);
  } else {
    return '#161411';
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return '#161411';
  const lum = 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  return lum < 0.28 ? '#ffffff' : '#161411';
}

/** Resolve a canonical TECH_AGES record from an `ageUp` event payload. */
function resolveAgeRecord(payload) {
  const raw = payload && payload.age ? payload.age : payload;
  if (!raw || typeof raw !== 'object') return TECH_AGES[0];
  if (raw.id && TECH_AGE_BY_ID[raw.id]) return { ...TECH_AGE_BY_ID[raw.id], ...raw };
  if (typeof raw.index === 'number' && TECH_AGES[raw.index]) return { ...TECH_AGES[raw.index], ...raw };
  return raw;
}

/**
 * Open the Railhead Dispatch broadsheet modal for an era transition.
 * Safe no-op in headless/non-DOM environments.
 *
 * @param {import('../app.js').App} app
 * @param {{ age?: object, prevAge?: object|null, autoTownEvolutionUnlocked?: boolean }} payload
 * @returns {{ close: () => void } | null}
 */
export function openEraDispatchModal(app, payload) {
  if (typeof document === 'undefined' || !document.body) return null;
  closeEraDispatchModal();

  const age = resolveAgeRecord(payload);
  const roman = age.roman || '';
  const accent = age.color || '#c98b1c';
  const badgeInk = contrastTextForHex(accent);
  const masthead = age.masthead || `THE RAILHEAD DISPATCH · ERA ${roman || 'MILESTONE'} SPECIAL EDITION`;
  const headline = age.headline || (age.name ? age.name.toUpperCase() : 'NEW ERA DAWNS');
  const narrative = age.narrative || age.desc || 'A new chapter of transport and civic engineering begins.';
  const worldShift = age.worldShift || age.desc || '';
  const isAgeV = Boolean(
    payload?.autoTownEvolutionUnlocked ||
    age.index === 4 ||
    age.roman === 'V' ||
    age.id === 'high_tech_republic' ||
    age.id === 'information_age',
  );
  const dateStr = app?.game?.state?.date
    ? `${app.game.state.date.year}`
    : '';

  const previousFocus = typeof document !== 'undefined' ? document.activeElement : null;
  let closed = false;
  let overlay = null;
  let card = null;
  let continueBtn = null;
  let techTreeBtn = null;

  const getFocusables = () => {
    if (card && typeof card.querySelectorAll === 'function') {
      const found = Array.from(card.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (found.length > 0) return found;
    }
    return [continueBtn, techTreeBtn].filter(Boolean);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = getFocusables();
      if (focusables.length === 0) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (e.shiftKey) {
        if (active === first || !focusables.includes(active)) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof last.focus === 'function') last.focus();
        }
      } else if (active === last || !focusables.includes(active)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof first.focus === 'function') first.focus();
      } else {
        e.stopPropagation?.();
      }
      return;
    }
    const isModalButtonActivate = (e.key === 'Enter' || e.key === ' ') && card && typeof card.contains === 'function' && card.contains(e.target);
    if (!isModalButtonActivate) {
      e.stopPropagation?.();
      e.stopImmediatePropagation?.();
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey, true);
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (activeModal === handle) activeModal = null;
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus(); } catch { /* ignore */ }
    }
  };

  const openTechTree = () => {
    close();
    const isNation = Boolean(app?.game?.state?.nation?.enabled);
    if (isNation) {
      app?.open?.('nationHub');
    } else {
      app?.open?.('supplyChain', 'research');
    }
  };

  const mastheadRow = el(
    'div.era-dispatch-masthead',
    {},
    el('span', { text: masthead }),
    dateStr ? el('span.mono', { text: dateStr }) : null,
  );

  const eraBadge = el('span.era-dispatch-badge', {
    text: roman ? `ERA ${roman} · ${age.shortName || age.name || ''}` : (age.name || 'ERA MILESTONE'),
    style: { background: accent, color: badgeInk },
  });

  const headlineEl = el('h2.era-dispatch-headline', {
    text: headline,
  });

  const narrativeEl = el('p.era-dispatch-narrative', {
    text: narrative,
  });

  const shiftBox = worldShift
    ? el(
      'div.era-dispatch-shift',
      {},
      el('div.era-dispatch-shift-label', { text: 'WORLD SHIFT' }),
      el('div.era-dispatch-shift-body', { text: worldShift }),
    )
    : null;

  const ageVCallout = isAgeV
    ? el(
      'div.era-dispatch-age5-callout',
      {},
      el('div.era-dispatch-age5-title', { text: 'AUTOMATIC TOWN EVOLUTION UNLOCKED' }),
      el('div.era-dispatch-age5-body', {
        text: 'Settlements across your Republic can now expand and modernize autonomously as transit and utilities flourish.',
      }),
    )
    : null;

  continueBtn = el('button.btn.sm', { type: 'button', text: 'Continue', onclick: close });
  techTreeBtn = el('button.btn.primary.sm', { type: 'button', text: 'View Tech Tree', onclick: openTechTree });
  const actions = el('div.era-dispatch-actions', {}, continueBtn, techTreeBtn);

  card = el(
    'div.era-dispatch-card',
    {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': headline,
      tabindex: '-1',
      style: `--era-accent:${accent};`,
    },
    mastheadRow,
    eraBadge,
    headlineEl,
    narrativeEl,
    shiftBox,
    ageVCallout,
    actions,
  );

  overlay = el('div.era-dispatch-overlay', {}, card);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener('keydown', (e) => { e.stopPropagation?.(); });
  document.body.appendChild(overlay);
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey, true);
  const initialFocus = getFocusables()[0] || card;
  if (initialFocus && typeof initialFocus.focus === 'function') {
    try { initialFocus.focus(); } catch { /* ignore */ }
  }

  const handle = { close };
  activeModal = handle;
  return handle;
}
