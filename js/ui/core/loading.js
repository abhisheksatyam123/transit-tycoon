/**
 * Full-screen "busy" overlay shown while a large world is generated (blocking Game.create).
 * Callers must yield one frame (see `runWithLoading`) so the overlay actually paints first.
 */

/** @type {HTMLElement|null} */
let overlayEl = null;

function ensureOverlay() {
  if (overlayEl) return overlayEl;
  overlayEl = document.createElement('div');
  overlayEl.id = 'loading-overlay';
  overlayEl.setAttribute('role', 'status');
  const card = document.createElement('div');
  card.className = 'loading-card';
  const spin = document.createElement('div');
  spin.className = 'loading-spin';
  const text = document.createElement('div');
  text.className = 'loading-text';
  card.appendChild(spin);
  card.appendChild(text);
  overlayEl.appendChild(card);
  document.body.appendChild(overlayEl);
  return overlayEl;
}

/**
 * Show the centred dark-glass loading overlay.
 * @param {string} text
 */
export function showLoading(text) {
  const el = ensureOverlay();
  el.hidden = false;
  el.setAttribute('role', 'status');
  const old = el.querySelector('.loading-error');
  if (old) old.remove();
  const spin = el.querySelector('.loading-spin');
  if (spin) spin.hidden = false;
  const t = el.querySelector('.loading-text');
  if (t) { t.hidden = false; t.textContent = text; }
}

/** Update the loading overlay message without re-creating DOM. */
export function setLoadingText(text) {
  if (!overlayEl) return;
  const t = overlayEl.querySelector('.loading-text');
  if (t) t.textContent = String(text || '');
}

/** Hide the overlay (no-op when never shown). */
export function hideLoading() {
  if (!overlayEl) return;
  overlayEl.hidden = true;
  const t = overlayEl.querySelector('.loading-text');
  if (t) t.textContent = '';
  const err = overlayEl.querySelector('.loading-error');
  if (err) err.remove();
}

/**
 * Keep the loading overlay visible with a useful failure message and a Reload action.
 * Called when startup sprite gating fails after bounded retries (no silent vector fallback).
 * @param {string} title
 * @param {any} err
 */
export function showLoadingFailure(title, err) {
  const el = ensureOverlay();
  el.hidden = false;
  el.setAttribute('role', 'alert');
  const spin = el.querySelector('.loading-spin');
  if (spin) spin.hidden = true;
  const t = el.querySelector('.loading-text');
  if (t) { t.hidden = true; t.textContent = ''; }
  const old = el.querySelector('.loading-error');
  if (old) old.remove();
  const box = document.createElement('div');
  box.className = 'loading-error';
  box.id = 'loading-error';
  box.style.cssText = 'max-width:560px;padding:16px 18px;border:1px solid #e0a12b;border-radius:8px;background:#1f1c18;color:#f3ede0;font:13px/1.45 system-ui,sans-serif;text-align:left;';
  const h = document.createElement('div');
  h.style.cssText = 'font-weight:600;font-size:15px;color:#e0a12b;margin-bottom:6px;';
  h.textContent = title || 'Loading failed';
  const msg = document.createElement('div');
  msg.style.cssText = 'color:#d8cfbf;margin-bottom:12px;white-space:pre-wrap;word-break:break-word;';
  const detail = err && err.message ? err.message : String(err || 'Unknown error');
  msg.textContent = 'Unit sprites could not be loaded (' + detail + '). The game has not started. Check your connection and try again.';
  const btn = document.createElement('button');
  btn.id = 'loading-reload-btn';
  btn.type = 'button';
  btn.textContent = 'Reload';
  btn.style.cssText = 'padding:7px 14px;border-radius:6px;border:1px solid #e0a12b;background:#2a241a;color:#f6d88a;cursor:pointer;font:inherit;';
  btn.addEventListener('click', () => { try { location.reload(); } catch { /* ignore */ } });
  box.appendChild(h);
  box.appendChild(msg);
  box.appendChild(btn);
  const card = el.querySelector('.loading-card') || el;
  card.appendChild(box);
}

/**
 * Show the overlay, wait two frames so it paints, run `fn` (blocking or async), hide it once it settles.
 * @template T
 * @param {string} text
 * @param {() => T | Promise<T>} fn
 * @returns {Promise<T>}
 */
export function runWithLoading(text, fn) {
  showLoading(text);
  return new Promise((resolve, reject) => {
    // fn may be async (snapshot fetch): keep the overlay until its promise settles
    const go = () => {
      Promise.resolve().then(fn).then(resolve, reject).finally(hideLoading);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go, 0)));
  });
}

/**
 * Human label for a scenario being built.
 * @param {string} id
 * @returns {string}
 */
export function buildingLabel(id) {
  return id && id !== 'random' ? 'Building ' + scenarioTitle(id) + '…' : 'Generating world…';
}

/**
 * Short display title for a scenario id (generic fallback: capitalised id).
 * @param {string} id
 * @returns {string}
 */
export function scenarioTitle(id) {
  return String(id).charAt(0).toUpperCase() + String(id).slice(1);
}
