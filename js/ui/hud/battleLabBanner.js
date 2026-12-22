/**
 * Battle Lab viewer banner (`?battle=<id>`): live unit counts, battle clock, result, speed buttons and a
 * scenario picker. Reads state.civRts.battleLab (js/simulation/civ/battle/civBattleLab.js); changing battle reloads the page.
 */
import { BATTLE_LAB_SCENARIOS, BATTLE_LAB_BY_ID } from '../../simulation/civ/battle/civBattleLab.js';
import { BASE_TPS } from '../core/loop.js';
import { CIV_UNIT_BY_ID } from '../../config/civ/civUnits.js';

const NAMES = { 1: 'Blue', 2: 'Red' };
const COLORS = { 1: '#60a5fa', 2: '#f87171' };

function battleUrl(id, swap) {
  const q = new URLSearchParams(location.search);
  q.set('battle', id);
  if (swap) q.set('swap', '1'); else q.delete('swap');
  return location.pathname + '?' + q.toString();
}

/**
 * Mount the banner; returns its element (removed when `signal` aborts).
 * @param {any} app  App (app.game, app.setSpeed, app.effectiveSpeed)
 * @param {AbortSignal} [signal]
 * @returns {HTMLElement}
 */
export function mountBattleLabBanner(app, signal) {
  const el = document.createElement('div');
  el.id = 'battle-lab-banner';
  el.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:60;min-width:420px;max-width:92vw;'
    + 'padding:8px 12px;border-radius:8px;background:rgba(20,18,16,0.88);color:#f3ede0;font:13px/1.4 system-ui,sans-serif;'
    + 'box-shadow:0 2px 10px rgba(0,0,0,0.4);text-align:center;pointer-events:auto;';
  const lab0 = app.game?.state?.civRts?.battleLab;
  const def = lab0 ? BATTLE_LAB_BY_ID[lab0.id] : null;
  const swap = new URLSearchParams(location.search).get('swap') === '1';

  const title = document.createElement('div');
  title.style.cssText = 'font-weight:600;font-size:14px;';
  title.textContent = def ? 'Battle Lab: ' + def.title : 'Battle Lab';
  const comp = document.createElement('div');
  comp.style.cssText = 'font-size:11px;color:#cfc6b6;';
  const unitName = (t) => CIV_UNIT_BY_ID[t]?.name || t.replace(/_/g, ' ');
  const fmt = (c) => Object.entries(c).map(([t, n]) => n + ' ' + unitName(t)).join(', ');
  if (def) {
    comp.innerHTML = '';
    for (const fid of [1, 2]) {
      const c = fid === 1 ? def.blue : def.red;
      const types = Object.keys(c).length;
      const total = Object.values(c).reduce((a, b) => a + b, 0);
      if (types <= 6) {
        const span = document.createElement('div');
        span.style.color = COLORS[fid];
        span.textContent = NAMES[fid] + ': ' + fmt(c);
        comp.appendChild(span);
      } else {
        // big mixed armies: one line, full roster on demand
        const det = document.createElement('details');
        det.style.cssText = 'color:' + COLORS[fid] + ';text-align:left;max-height:30vh;overflow:auto;';
        const sum = document.createElement('summary');
        sum.style.cssText = 'cursor:pointer;text-align:center;';
        sum.textContent = NAMES[fid] + ': ' + total + ' units, ' + types + ' unit types (show)';
        const body = document.createElement('div');
        body.style.cssText = 'font-size:11px;color:#cfc6b6;padding:2px 6px;';
        body.textContent = fmt(c);
        det.append(sum, body);
        comp.appendChild(det);
      }
    }
    if (Object.values(def.blue).reduce((a, b) => a + b, 0) > 150) {
      const hint = document.createElement('div');
      hint.style.cssText = 'font-size:11px;color:#9c927f;margin-top:2px;';
      hint.textContent = '500+ units: all unit sprites stay visible when zoomed out.';
      comp.appendChild(hint);
    }
  }
  const score = document.createElement('div');
  score.dataset.role = 'score';
  score.style.cssText = 'font-size:18px;font-weight:700;margin:4px 0;font-variant-numeric:tabular-nums;';
  const status = document.createElement('div');
  status.dataset.role = 'status';
  status.style.cssText = 'font-size:12px;color:#e0a12b;min-height:16px;';

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;justify-content:center;align-items:center;flex-wrap:wrap;margin-top:6px;';
  const btn = (label, onClick, titleText) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (titleText) b.title = titleText;
    b.style.cssText = 'padding:2px 8px;border-radius:4px;border:1px solid #6b5e4a;background:#2b2620;color:#f3ede0;cursor:pointer;font:12px system-ui,sans-serif;';
    b.addEventListener('click', onClick);
    return b;
  };
  for (const [label, s] of [['⏸', 0], ['0.25×', 0.25], ['0.5×', 0.5], ['1×', 1], ['2×', 2]]) {
    const b = btn(label, () => app.setSpeed?.(s), s === 0 ? 'Pause' : 'Game speed ' + label);
    b.dataset.speed = String(s);
    row.appendChild(b);
  }
  row.appendChild(btn('↻ Restart', () => { location.href = battleUrl(lab0?.id || BATTLE_LAB_SCENARIOS[0].id, swap); }, 'Restart this battle'));
  row.appendChild(btn('⇄ Swap sides', () => { location.href = battleUrl(lab0?.id || BATTLE_LAB_SCENARIOS[0].id, !swap); }, 'Swap starting sides and spawn order'));
  const pick = document.createElement('select');
  pick.setAttribute('aria-label', 'Choose battle');
  pick.style.cssText = 'padding:2px 4px;border-radius:4px;background:#2b2620;color:#f3ede0;border:1px solid #6b5e4a;font:12px system-ui,sans-serif;';
  for (const s of BATTLE_LAB_SCENARIOS) {
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.era + ': ' + s.title;
    if (lab0 && s.id === lab0.id) o.selected = true;
    pick.appendChild(o);
  }
  pick.addEventListener('change', () => { location.href = battleUrl(pick.value, false); });
  row.appendChild(pick);

  el.append(title, comp, score, status, row);
  document.body.appendChild(el);

  const update = () => {
    const st = app.game?.state;
    const lab = st?.civRts?.battleLab;
    if (!lab) { score.textContent = ''; status.textContent = 'No battle running'; return; }
    const now = Number(st.tick) || 0;
    const end = lab.endTick ?? now;
    const secs = Math.max(0, (end - lab.startTick) / BASE_TPS).toFixed(1);
    score.innerHTML = '';
    for (const fid of [1, 2]) {
      const s = document.createElement('span');
      s.style.color = COLORS[fid];
      s.textContent = NAMES[fid] + ' ' + (lab.alive?.[fid] ?? 0) + '/' + (lab.start?.[fid] ?? 0);
      score.appendChild(s);
      if (fid === 1) score.appendChild(document.createTextNode('  vs  '));
    }
    score.appendChild(document.createTextNode('   ·   ' + secs + ' s'));
    if (app.simStopped?.()) {
      status.textContent = 'Simulation stopped after an error. Press Restart.';
    } else if (lab.endTick != null) {
      status.textContent = lab.winner ? NAMES[lab.winner] + ' wins with ' + lab.alive[lab.winner] + ' units left after ' + secs + ' s' : (lab.timedOut ? 'No winner after 5 minutes' : 'Both armies destroyed');
    } else {
      const sp = app.effectiveSpeed?.() ?? 1;
      status.textContent = sp === 0 ? 'Paused' : 'Fighting… (game speed ' + sp + '×)';
    }
    el.dataset.alive1 = String(lab.alive?.[1] ?? 0);
    el.dataset.alive2 = String(lab.alive?.[2] ?? 0);
    el.dataset.ended = lab.endTick != null ? '1' : '0';
  };
  update();
  const timer = setInterval(update, 250);
  signal?.addEventListener('abort', () => { clearInterval(timer); el.remove(); }, { once: true });
  return el;
}
