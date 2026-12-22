/**
 * Company window (gap #25 stage 2): one row per company (the player plus AI rivals) with name, colour,
 * money, loan, value, vehicles, stations and last-year profit. Opened from the League tab.
 */
import { el, clear } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { liveCompanyValue, rivalValue } from './graphs.js';
import { playerSharesOf, sharePrice, shareBlock } from '../../../simulation/company/shares.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { playerColourOf, COMPANY_COLOURS } from '../../../simulation/company/companyColour.js';
import { presidentDisplayName, presidentFaceId, MAX_PRESIDENT_FACE_ID, PRESIDENT_DEFAULT_NAME } from '../../../simulation/core/cmdRename.js';
import { openRename } from '../../core/rename.js';
import { openCompanyInfrastructure } from './companyInfrastructure.js';
import '../../../simulation/company/ai/aiCompanies.js';
import { featureItemShown } from '../../core/featureUi.js';
import { localCompany, localCompanyId } from '../../core/localCompany.js';
import { isTechDrivenAges, getCurrentTechAge } from '../../../simulation/progression/techTree.js';
import { getMpStandings } from '../../../simulation/company/mpVictory.js';

/** Rows for the company window: the player first, then the rivals (pure, testable). */
export function companyRows(state, ownerId = state?.activeCompanyId ?? null) {
  const rows = [];
  const c = state.company;
  const veh = (id) => state.vehicles.filter((v) => (id == null ? v.ownerId == null : v.ownerId === id));
  const stn = (id) => state.stations.filter((s) => (id == null ? s.ownerId == null : s.ownerId === id)).length;
  const lastMonth = (co) => {
    const hist = (co && co.ledger && co.ledger.history) || [];
    if (!hist.length) return 0;
    const h = hist[hist.length - 1];
    return (h.income || 0) - (h.expenses || 0);
  };
  rows.push({ name: c.name || 'Player', colour: playerColourOf(state), player: true, isHuman: true, money: c.money, loan: c.loan, value: liveCompanyValue(state, c),
    vehicles: veh(null).length, stations: stn(null), profit: lastMonth(c), bankrupt: !!c.bankrupt });
  for (const r of state.rivals || []) {
    // live value/fleet: the stored companyValue and stats are only refreshed at month end (and go stale
    // once a rival is taken over or wound up); the league rows already use these live forms
    const bankrupt = !!(r.bankrupt || r.taken);
    const hasHist = !!(r.ledger && Array.isArray(r.ledger.history) && r.ledger.history.length);
    const profit = bankrupt ? 0 : (hasHist ? lastMonth(r) : (r.stats && typeof r.stats.profit === 'number' ? r.stats.profit : 0));
    rows.push({ name: r.name, colour: r.colour, player: false, isHuman: !!r.isHuman, money: r.money, loan: r.loan, value: rivalValue(state, r),
      vehicles: veh(r.id).length, stations: stn(r.id), profit, bankrupt,
      id: r.id, offer: !bankrupt && !r.isHuman && r.takeoverOffer ? r.takeoverOffer.price : null,
      shares: playerSharesOf(r, ownerId), sharePrice: sharePrice(r), buyBlock: shareBlock(state, r.id, 'buy', ownerId), sellBlock: shareBlock(state, r.id, 'sell', ownerId) });
  }
  return rows;
}


const FACE_SKIN = ['#f1c27d','#e0ac69','#c68642','#8d5524','#ffdbac','#f8d7b0','#e2b06a','#a66a2e'];
function faceAvatarSVG(faceId){ const id=((faceId||0)%16+16)%16; const hi=id%4, sk=id>>2, skin=FACE_SKIN[sk]; const hair=['#222','#6b4f2a','#b0b0b0','#d9a05b'][hi]; const glasses=hi>=2?' <circle cx="22" cy="24" r="5" fill="none" stroke="#111"/><circle cx="32" cy="24" r="5" fill="none" stroke="#111"/>':''; const tie=sk%2===0?' <path d="M27 36 l-3 8 7 6 7-6 -3-8 z" fill="#3366cc"/>':''; return `<svg viewBox="0 0 54 54" width="36" height="36" role="img" aria-label="President face ${id}"><circle cx="27" cy="27" r="26" fill="#dfe8f5"/><circle cx="27" cy="26" r="15" fill="${skin}"/><path d="M12 24 a15 15 0 0 1 30 0 l0 -4 a15 10 0 0 0 -30 0 z" fill="${hair}"/>${glasses}${tie}<circle cx="21" cy="25" r="1.8" fill="#111"/><circle cx="33" cy="25" r="1.8" fill="#111"/><path d="M21 33 q6 5 12 0" stroke="#111" fill="none"/></svg>`; }
function localPresidentName(app){ const co=localCompany(app); if(co && co!==app.game?.state?.company) return co.presidentName || PRESIDENT_DEFAULT_NAME; return presidentDisplayName(app.game.state); }
function localPresidentFaceId(app){ const co=localCompany(app); if(co && co!==app.game?.state?.company) return co.presidentFaceId || 0; return presidentFaceId(app.game.state); }
function presidentFaceRow(app, refresh){ const wrap=el('p.small.president-face'); wrap.innerHTML=''; const fid=localPresidentFaceId(app); const av=el('span.president-avatar'); av.innerHTML=faceAvatarSVG(fid); wrap.appendChild(av); wrap.appendChild(document.createTextNode(' President face '+fid+' ')); const picker=el('span.face-picker'); picker.style.display='none'; for(let i=0;i<=MAX_PRESIDENT_FACE_ID;i++){ const b=el('button.face-option',{type:'button',title:'Face '+i,'aria-label':'Face '+i, onclick:()=>{ const r=app.game.setCompanyManagerFace(i); if(!r.ok){app.toast(r.error,'error',true);return;} app.toast('Manager face: '+i,'good'); refresh(); }}); b.innerHTML=faceAvatarSVG(i); b.style.margin='2px'; b.style.padding='2px'; b.style.border=i===fid?'2px solid #007bff':'1px solid #ccc'; picker.appendChild(b); } wrap.appendChild(el('button.btn',{type:'button',text:'Change face…', onclick:()=>{ picker.style.display=picker.style.display==='none'?'block':'none'; }})); wrap.appendChild(picker); return wrap; }

/** Buy 25% / Sell 25% buttons for a rival (disabled with the reason as tooltip, shares setting must be on). */
function shareButtons(app, r) {
  const state = app.game.state;
  const wrap = el('span');
  const price = money(r.sharePrice);
  for (const action of ['buy', 'sell']) {
    const why = action === 'buy' ? r.buyBlock : r.sellBlock;
    const label = (action === 'buy' ? 'Buy ' : 'Sell ') + price;
    const btn = el('button', { text: label, title: why || (action === 'buy' ? 'Buy one 25% share for ' + price : 'Sell one 25% share for ' + price),
      disabled: !!why, onclick: () => app.game.tradeShare(r.id, action) });
    wrap.appendChild(btn);
    wrap.appendChild(document.createTextNode(' '));
  }
  return wrap;
}

/**
 * Company colour chooser (OpenTTD company colour): the 16 company colours; a colour a rival uses is disabled.
 * The choice is applied through game.setCompanyColour (CmdSetCompanyColour).
 * @param {import('../../core/app.js').App} app
 */
function colourChooser(app) {
  const state = app.game.state;
  const localId = localCompanyId(app);
  const local = localCompany(app);
  const cur = localId == null ? playerColourOf(state) : (local && local.colour) || playerColourOf(state);
  const taken = new Set();
  if (localId != null) taken.add(String(playerColourOf(state) || '').toLowerCase());
  for (const r of state.rivals || []) {
    if (localId != null && r.id === localId) continue;
    taken.add(String(r.colour || '').toLowerCase());
  }
  const wrap = el('div.colour-chooser');
  wrap.appendChild(el('p.small', { text: 'Your company colour (rivals keep theirs):' }));
  const row = el('div.colour-row');
  for (const c of COMPANY_COLOURS) {
    const isTaken = taken.has(c.hex) && c.hex !== cur;
    const b = el('button.colour-swatch', { type: 'button', title: isTaken ? c.name + ' (used by a rival)' : c.name,
      'aria-label': c.name, 'aria-pressed': String(c.hex === cur), disabled: isTaken,
      style: { background: c.hex, width: '20px', height: '20px', margin: '2px', border: c.hex === cur ? '2px solid #fff' : '1px solid #0008', outline: c.hex === cur ? '2px solid #000' : 'none' },
      onclick: () => {
        const res = app.game.setCompanyColour(c.hex);
        if (!res.ok) { app.toast(res.error, 'error', true); return; }
        app.toast('Company colour: ' + c.name, 'good');
        app.renderer.invalidateGround();
        app.ui.refreshToolbar?.();
      } });
    row.appendChild(b);
  }
  wrap.appendChild(row);
  return wrap;
}

/** Vehicle types of the colour scheme (cmdGroup.js TYPE_COLOUR_KEYS) with their labels. */
const SCHEME_TYPES = [['rail', 'Trains & metro'], ['road', 'Buses & trucks'], ['tram', 'Trams'], ['air', 'Aircraft'], ['ship', 'Ships']];
/** Colour rows for the feature-gated types only while their flag is on; the rail row drops 'metro' while it is off. */
const schemeRows = () => SCHEME_TYPES.filter(([type]) => featureItemShown(type))
  .map(([type, label]) => [type, type === 'rail' && !featureItemShown('metro') ? 'Trains' : label]);

/**
 * Colour scheme (OpenLoco CompanyWindow colour scheme tab / OpenTTD livery, simplified): one swatch row per vehicle
 * type, same swatches as the group livery; 'Company colour' resets a type. Rebuilt only when the scheme changes.
 * @param {import('../../core/app.js').App} app
 */
function colourScheme(app) {
  const wrap = el('div.colour-scheme');
  let sig = null;
  wrap.update = () => {
    const co = localCompany(app) || app.game.state.company;
    const tc = co.typeColours || {};
    const s = JSON.stringify(tc) + (co.colour || '');
    if (s === sig) return;
    sig = s;
    const rows = schemeRows().map(([type, label]) => {
      const cur = tc[type] || null;
      const set = (hex) => { app.exec(app.game.setTypeColour(type, hex), { sound: 'click' }); app.wm.updateAll(); };
      return el('div.colour-row', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center', margin: '2px 0' } },
        el('span.small', { text: label, style: { width: '120px' } }),
        ...COMPANY_COLOURS.map((c) => el('button.colour-swatch', { type: 'button',
          title: c.name, 'aria-label': label + ' colour ' + c.name, 'aria-pressed': String(c.hex === cur),
          style: { background: c.hex, width: '16px', height: '16px', margin: '1px', border: c.hex === cur ? '2px solid #fff' : '1px solid #0008', outline: c.hex === cur ? '2px solid #000' : 'none' },
          onclick: () => set(c.hex) })),
        el('button.btn.sm', { type: 'button', text: 'Company colour', title: 'Draw ' + label.toLowerCase() + ' in the company colour', disabled: !cur, onclick: () => set(null) }));
    });
    wrap.replaceChildren(el('p.small', { text: 'Colour scheme (per vehicle type; group colour overrides):' }), ...rows);
  };
  wrap.update();
  return wrap;
}

/** @param {import('../../core/app.js').App} app */
export function openCompanies(app) {
  return app.wm.open('companies', {
    title: 'Companies',
    width: Math.min(getSetting(app.game.state, 'shares') ? 1040 : 620, Math.max(320, (typeof window !== 'undefined' ? window.innerWidth : 900) - 24)),
    build(body) {
      const table = el('div.table-wrap');
      body.appendChild(table);
      const scheme = colourScheme(app);
      body.appendChild(scheme);
      let sig = '';
      return () => {
        const localId = localCompanyId(app);
        const rows = companyRows(app.game.state, localId ?? app.game.state.activeCompanyId ?? null);
        const local = localCompany(app) || app.game.state.company;
        const withShares = !!getSetting(app.game.state, 'shares');
        const techAges = isTechDrivenAges(app.game.state);
        const rowAges = techAges ? rows.map((r) => getCurrentTechAge(app.game.state, r.player ? null : r.id)) : null;
        const cheated = !!app.game.state.cheated; // OpenTTD marks a cheated company (lazy state.cheated, simulation/company/cheats.js)
        scheme.update(); // cheap: rebuilds only when the scheme changed
        const hasMpVictory = !!app.game.state.mpVictory;
        const rankMap = new Map();
        if (hasMpVictory) {
          const standings = getMpStandings(app.game.state) || [];
          for (let idx = 0; idx < standings.length; idx++) {
            const entry = standings[idx];
            if (!entry) continue;
            rankMap.set(entry.companyId ?? null, Number.isFinite(entry.rank) ? entry.rank : (idx + 1));
          }
        }
        const rankSig = hasMpVictory ? Array.from(rankMap.entries()).map(([k, v]) => `${k}:${v}`).join(',') : '';
        const ageSig = rowAges ? rowAges.map((a) => (a ? a.id : '')).join(',') : '';
        const s = JSON.stringify(rows) + withShares + techAges + ageSig + rankSig + String(localId ?? '') + cheated + localPresidentName(app) + localPresidentFaceId(app);
        if (s === sig) return;
        sig = s;
        clear(table);
        const head = ['Company', ...(techAges ? ['Age'] : []), 'Money', 'Loan', 'Value', 'Vehicles', 'Stations', 'Last-month profit', 'Takeover'].concat(withShares ? ['Shares', 'Trade 25%'] : []);
        const tbl = el('table.ledger');
        tbl.appendChild(el('tr', null, head.map((h) => el('th', { text: h }))));
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowAge = rowAges ? rowAges[i] : null;
          const isYou = localId == null ? r.player : r.id === localId;
          const rank = hasMpVictory ? rankMap.get(r.player ? null : r.id) : null;
          tbl.appendChild(el('tr', null,
            el('td.lbl', null,
              rank != null ? el('span.mono', { text: `#${rank} `, style: { fontWeight: '700', marginRight: '4px', color: rank === 1 ? 'var(--accent, #e0a12b)' : 'var(--ink-muted, #a69d8f)' } }) : null,
              el('span', { style: { display: 'inline-block', width: '10px', height: '10px', background: r.colour, marginRight: '6px' } }),
              el('span', { text: r.name + (isYou ? ' (you)' : '') + (r.bankrupt ? ' [bankrupt]' : '') })),
            techAges && rowAge ? el(`td.mono${(rowAge.index === 5 || rowAge.id === 'ai_robotics_age') ? '.is-age6' : ''}`, {
              text: `${rowAge.roman} · ${rowAge.shortName}`,
              title: rowAge.name,
              style: (rowAge.index === 5 || rowAge.id === 'ai_robotics_age')
                ? { color: rowAge.color || '#22d3ee', fontWeight: '700' }
                : undefined,
            }) : null,
            el('td.mono', { text: money(r.money) }),
            el('td.mono', { text: money(r.loan) }),
            el('td.mono' + (r.value < 0 ? '.neg' : ''), { text: money(r.value) }),
            el('td.mono', { text: String(r.vehicles) }),
            el('td.mono', { text: String(r.stations) }),
            el('td.mono' + (r.profit < 0 ? '.neg' : '.pos'), { text: money(r.profit) }),
            el('td', null, r.offer == null || isYou ? null : el('button', { text: 'Buy for ' + money(r.offer), onclick: () => app.game.acceptTakeover(r.id) })),
            withShares ? el('td.mono', { text: (r.player || r.isHuman || isYou) ? '' : (r.shares * 25) + '%' }) : null,
            withShares ? el('td', null, (!r.player && !r.isHuman && !isYou) ? shareButtons(app, r) : null) : null));
        }
        table.appendChild(tbl);
        // Company and President rename (OpenTTD CmdRenameCompany / CmdRenamePresident)
        table.appendChild(el('p.small', null, el('span', { text: 'Company: ' + (local.name || 'Player') + ' ' }),
          el('button.btn', { type: 'button', text: 'Rename…', onclick: () => openRename(app, 'company') })));
        table.appendChild(el('p.small', null, el('span', { text: 'President: ' + localPresidentName(app) + ' ' }),
          el('button.btn', { type: 'button', text: 'Rename…', onclick: () => openRename(app, 'president') })));
        table.appendChild(presidentFaceRow(app, () => { sig=''; }));
        if (cheated) table.appendChild(el('p.small.neg', { text: 'Cheated game: a cheat was used (Settings > Cheats).' }));
        table.appendChild(colourChooser(app));
        // Read-only owned-infrastructure window (OpenTTD CompanyInfrastructureWindow)
        table.appendChild(el('div.btn-row', null,
          el('button.btn', { type: 'button', text: 'Infrastructure…', title: 'Owned infrastructure pieces and monthly maintenance (read-only)',
            onclick: () => openCompanyInfrastructure(app) })));
      };
    },
  });
}
