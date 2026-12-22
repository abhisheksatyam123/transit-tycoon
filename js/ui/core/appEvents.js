/**
 * Game-event audio/VFX subscriptions for App + the Age VI unlock banner DOM component.
 */
import { newsDisplay, newsLevel, loadNewsPrefs } from '../prefs/newsPrefs.js';
import { newsCategoryOf } from '../../simulation/core/news.js';
import { openEraDispatchModal } from '../windows/civ/eraDispatchModal.js';
import { signedMoney, money } from './format.js';
import { play, playVehicle } from '../../audio/sfx.js';
import { KIND_EXPLOSION, KIND_BRAKE_SPARK, KIND_SPARK, KIND_DARK } from '../../renderer/effects/particles.js';
import { isFxOn, isReduceMotion } from '../../renderer/transport/vehicleFx.js';
import { playEraAdvanceFanfare } from '../../audio/nationSfx.js';
import { checkBankruptcy } from '../windows/company/bankruptcy.js';
import { openEnginePreviewDialog, closeEnginePreviewDialog } from '../windows/transport/enginePreviewDialog.js';
import { recordGameEnd } from '../prefs/highscore.js';

/** Dismiss and remove any active Age VI unlock banner along with its timer & keydown listener. */
export function dismissAge6UnlockBanner() {
  if (typeof document === 'undefined') return;
  const banner = document.querySelector?.('.age6-unlock-banner');
  if (!banner) return;
  if (typeof banner._dismiss === 'function') banner._dismiss();
  else if (banner.parentNode) banner.parentNode.removeChild(banner);
}

/**
 * Mount the transient Age VI unlock banner in `document.body` with click/Esc/timeout cleanup.
 * @param {any} age
 */
export function showAge6UnlockBanner(age) {
  if (typeof document === 'undefined' || !document.body) return null;
  dismissAge6UnlockBanner();

  const banner = document.createElement('div');
  banner.className = 'age6-unlock-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.title = 'Click or press Esc to dismiss';

  const icon = document.createElement('span');
  icon.className = 'age6-unlock-banner-icon';
  icon.textContent = 'VI';

  const body = document.createElement('div');
  body.className = 'age6-unlock-banner-body';

  const title = document.createElement('div');
  title.className = 'age6-unlock-banner-title';
  title.textContent = 'AGE VI UNLOCKED — AI & ROBOTICS AGE';

  const sub = document.createElement('div');
  sub.className = 'age6-unlock-banner-sub';
  sub.textContent = (age && age.desc) || 'Autonomous pods, cargo drones, eVTOLs, neural maglev & eco-arcologies are now online.';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'age6-unlock-banner-close';
  closeBtn.setAttribute('aria-label', 'Dismiss Age VI unlock banner');
  closeBtn.textContent = '×';

  body.appendChild(title);
  body.appendChild(sub);
  banner.appendChild(icon);
  banner.appendChild(body);
  banner.appendChild(closeBtn);

  let dismissed = false;
  const onBannerKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      dismiss();
    }
  };
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', onBannerKey, true);
    }
    if (banner.parentNode) banner.parentNode.removeChild(banner);
  };

  banner._dismiss = dismiss;
  const timer = setTimeout(dismiss, 8000);
  closeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    dismiss();
  });
  banner.addEventListener('click', dismiss);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onBannerKey, true);
  }
  document.body.appendChild(banner);
  return banner;
}

/**
 * Subscribe an App instance to its game's audio/VFX/UI events.
 * Stores `[event, handler]` pairs on `app.subs`.
 * @param {any} app
 */
export function subscribeAppEvents(app) {
  const g = app.game;
  const on = (ev, fn) => { g.on(ev, fn); app.subs.push([ev, fn]); };

  on('levelCrossingClosed', (e) => {
    let spatial;
    if (e && typeof e.x === 'number' && typeof e.y === 'number') {
      spatial = { x: e.x, y: e.y };
    } else if (e && typeof e.i === 'number' && g.state && g.state.map && g.state.map.width > 0) {
      const w = g.state.map.width;
      spatial = { x: e.i % w, y: Math.floor(e.i / w) };
    }
    play('crossing', spatial);
  });

  on('income', (e) => {
    if (!e || typeof e.x !== 'number') return;
    const amt = e.amount || 0;
    app.renderer.addFloatingText(e.x, e.y, signedMoney(amt), amt >= 0 ? '#4ade80' : '#f87171');
    if (amt > 0) {
      const v = e.vehicleId != null ? app.findVehicle(e.vehicleId) : null;
      if (!v || v.ownerId == null) {
        const now = Date.now();
        if (now - app._lastIncomeSoundAt >= 400) {
          app._lastIncomeSoundAt = now;
          play('income', { x: e.x, y: e.y });
        }
      }
    }
  });

  on('vehicleArrived', (e) => {
    if (e && e.vehicle && e.vehicle.ownerId != null) return;
    const src = (e && e.vehicle && typeof e.vehicle.x === 'number') ? e.vehicle
      : (e && e.station && typeof e.station.x === 'number') ? e.station
      : null;
    playVehicle('ding', src ? { x: src.x, y: src.y } : undefined);
  });

  on('news', (n) => {
    const d = newsDisplay(newsLevel(loadNewsPrefs(), newsCategoryOf(n)));
    const eff = app._newsLimiter.decide(n, d);
    if (eff.sound) play('news');
    if (eff.flash) app.ui.onNews(n);
    if (d.flash || d.toast) app.lastNewsItem = null; // visible item restarts the 'last message' cycle at the newest
    if (eff.toast) app.showNewsPopup(n, false, eff.groupKey ? { groupKey: eff.groupKey } : undefined);
  });

  on('disaster', (e) => { // disasters.js: smoke burst at the crash / collision point
    if (!e || typeof e.x !== 'number' || !app.renderer || !app.renderer.smoke) return;
    const p = app.renderer.tileCenterScreen(e.x, e.y);
    for (let k = 0; k < 14; k++) app.renderer.smoke.emit(p.x, p.y, 4 + (k % 4), k % 2 === 0);
  });

  on('crash', (e) => { // planeCrash.js / collisionSim.js: explosion + sparks + smoke + SFX
    if (!e || typeof e.x !== 'number') return;
    play(e.severity === 'minor' ? 'crash_minor' : 'crash_major', { x: e.x, y: e.y });
    if (!app.renderer || !app.renderer.smoke || !isFxOn()) return;
    const p = app.renderer.tileCenterScreen(e.x, e.y);
    const smoke = app.renderer.smoke;
    const isMinor = e.severity === 'minor';
    if (isReduceMotion()) {
      for (let k = 0; k < (isMinor ? 3 : 6); k++) smoke.add(p.x, p.y, 3 + (k % 3), KIND_DARK, 1.4);
      return;
    }
    const fireCount = isMinor ? 3 : 10;
    const sparkCount = isMinor ? 4 : 12;
    const smokeCount = isMinor ? 4 : 10;
    for (let k = 0; k < fireCount; k++) smoke.add(p.x, p.y, 2.5 + (k % 3) * 0.8, KIND_EXPLOSION, 0.7 + (k % 3) * 0.15);
    for (let k = 0; k < sparkCount; k++) smoke.add(p.x, p.y, 1.4 + (k % 2) * 0.5, k % 2 === 0 ? KIND_BRAKE_SPARK : KIND_SPARK, 0.45 + (k % 3) * 0.1);
    for (let k = 0; k < smokeCount; k++) smoke.add(p.x, p.y, 4 + (k % 4), KIND_DARK, 1.8 + (k % 3) * 0.4);
  });

  on('goal', (goal) => {
    play('news');
    const rewardText = goal && goal.reward > 0 ? ` +${money(goal.reward)}` : '';
    app.toast(`Goal complete: ${goal.title}!${rewardText}`, 'good', false, 6000);
  });

  on('ageUp', (e) => {
    const isLocal = ((e?.companyId ?? null) === (app.localCompanyId ?? null));
    const state = app.game && app.game.state;
    const age = (e && e.age) ? e.age : e;
    const autoTownUnlocked = !!(
      e?.autoTownEvolutionUnlocked ||
      (isLocal && age?.index === 4 && state?.settings?.manualTownEvolutionUntilInfoAge)
    );
    if (!isLocal && !e?.autoTownEvolutionUnlocked) return;
    const ageName = (age && (age.name || (age.roman ? `Age ${age.roman}` : ''))) || 'a new Age';
    const isAge6 = !!(age && (age.index === 5 || age.roman === 'VI' || age.id === 'ai_robotics_age'));
    if (isLocal) {
      playEraAdvanceFanfare(age?.index ?? 1);
      app.toast(`Entered ${ageName}!`, isAge6 ? 'age6' : 'good', false, 7000);
      openEraDispatchModal(app, { age, prevAge: e?.prevAge || null, autoTownEvolutionUnlocked: autoTownUnlocked });
    }
    if (autoTownUnlocked) {
      app.toast('Information Age reached — automatic town evolution is now unlocked!', 'good', false, 8000);
    }
    if (isLocal && isAge6) {
      showAge6UnlockBanner(age);
    }
  });

  on('objective', (e) => {
    if (!e || e.status === 'active') return;
    recordGameEnd(g.state, e.status);
    app.open('objective');
  });

  on('month', () => { app.onMonth(); checkBankruptcy(app); });
  on('enginePreview', (e) => { if (e && e.modelId) openEnginePreviewDialog(app, e.modelId); });
  on('enginePreviewClosed', () => closeEnginePreviewDialog());
  on('vehicleReplaced', (e) => {
    if (e && e.oldId != null && e.newId != null && app.followId === e.oldId) {
      app.follow(e.newId);
    }
  });
}

/**
 * Remove all game event listeners registered on `app.subs` and clean up any active Age VI banner.
 * @param {any} app
 */
export function unsubscribeAppEvents(app) {
  for (const [ev, fn] of app.subs) {
    try { app.game.off(ev, fn); } catch { /* ignore */ }
  }
  app.subs = [];
  dismissAge6UnlockBanner();
}
