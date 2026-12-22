/**
 * Station window: waiting cargo, ratings, acceptance, vehicles with this station in orders.
 * Opening it selects the station (catchment overlay on the map).
 */
import { el, setText, bar, setBar } from '../../core/dom.js';
import { cargoChip, cargoName } from '../../core/cargo.js';
import { num } from '../../core/format.js';
import { heading, packetTotal, listOrEmpty } from '../common.js';
import { openRename } from '../../core/rename.js';
import { styleById } from '../../../config/transport/stationTypes.js';
import { MAX_WAITING, TICKS_PER_DAY } from '../../../simulation/core/constants.js';
import { catchRadius } from '../../../simulation/transport/stations/stations.js';
import { viaBreakdown } from '../../../simulation/transport/stations/cargodist.js';
import { stationCargoRatingDetail } from '../../../simulation/transport/stations/stationCargo.js';
import { platformWarning, stationMaxPlatform } from '../../../simulation/transport/rail/platformLength.js';
import { isLocalOwner } from '../../core/localCompany.js';
import { stackedBarSvg, svgNode, CHART_PALETTE, escSvg } from '../../core/svgCharts.js';

/**
 * Rating breakdown tooltip (UI-only): the components of the daily rating target for one cargo.
 * @param {ReturnType<typeof stationCargoRatingDetail>} d
 * @param {string} name cargo name
 * @returns {string}
 */
export function ratingTooltip(d, name) {
  const lines = [`${name} rating ${d.current !== undefined ? Math.round(d.current) + '%' : '—'} (target ${Math.round(d.total / 2)}%)`];
  for (const s of d.steps) lines.push(`${s.delta >= 0 ? '+' : ''}${s.delta}  ${s.label}`);
  lines.push(`= ${d.total}/200 (shown as ${Math.round(d.total / 2)}%)`);
  return lines.join('\n');
}

/**
 * Summarize rail platform count, occupancy, max length, and train overhang warnings (pure, read-only).
 * @param {any} state
 * @param {any} st
 * @param {any[]} [servingVehicles]
 * @returns {{totalPlatforms:number, occupiedPlatforms:number, maxLength:number, overhangCount:number, overhangVehicles:Array<{id:number,name:string,warning:string}>}}
 */
export function stationPlatformSummary(state, st, servingVehicles = []) {
  const empty = { totalPlatforms: 0, occupiedPlatforms: 0, maxLength: 0, overhangCount: 0, overhangVehicles: [] };
  if (!state || !state.map || !st || !Array.isArray(st.tiles)) return empty;
  const W = state.map.width;
  const H = state.map.height;
  const tiles = state.map.tiles;

  const railTiles = st.tiles.filter((t) => t.kind === 'rail');
  if (!railTiles.length) return empty;

  // Group contiguous rail tiles of the same station and axis into distinct platforms
  const visited = new Set();
  /** @type {Set<number>[]} */
  const runs = [];
  for (const rt of railTiles) {
    const k0 = rt.y * W + rt.x;
    if (visited.has(k0)) continue;
    const b0 = tiles[k0] && tiles[k0].building;
    const axis = (b0 && b0.axis) || rt.axis || 'x';
    const dx = axis === 'x' ? 1 : 0;
    const dy = axis === 'y' ? 1 : 0;
    const run = new Set([k0]);
    visited.add(k0);
    for (const sign of [1, -1]) {
      for (let i = 1; i <= 64; i++) {
        const nx = rt.x + dx * i * sign;
        const ny = rt.y + dy * i * sign;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
        const nk = ny * W + nx;
        const nb = tiles[nk] && tiles[nk].building;
        if (!nb || nb.type !== 'station' || nb.stationId !== st.id || nb.kind !== 'rail' || (nb.axis || 'x') !== axis) break;
        run.add(nk);
        visited.add(nk);
      }
    }
    runs.push(run);
  }

  // Collect tile keys occupied by any active train head or consist body
  const occupiedKeys = new Set();
  for (const v of state.vehicles || []) {
    if (!v || v.kind !== 'train' || v.state === 'depot') continue;
    if (Number.isInteger(v.tx) && Number.isInteger(v.ty)) occupiedKeys.add(v.ty * W + v.tx);
    if (Array.isArray(v.history)) {
      for (const c of v.history) {
        if (c && Number.isInteger(c.x) && Number.isInteger(c.y)) occupiedKeys.add(c.y * W + c.x);
      }
    }
  }

  let occupiedPlatforms = 0;
  for (const run of runs) {
    let occ = false;
    for (const k of run) {
      if (occupiedKeys.has(k)) { occ = true; break; }
    }
    if (occ) occupiedPlatforms++;
  }

  const maxLength = stationMaxPlatform(state, st) || runs.reduce((m, r) => Math.max(m, r.size), 0);
  const overhangVehicles = [];
  for (const v of servingVehicles || []) {
    const warning = platformWarning(state, v, st);
    if (warning) overhangVehicles.push({ id: v.id, name: v.name || `Train ${v.id}`, warning });
  }

  return {
    totalPlatforms: runs.length,
    occupiedPlatforms,
    maxLength,
    overhangCount: overhangVehicles.length,
    overhangVehicles,
  };
}

/**
 * Render a crisp schematic SVG platform occupancy strip:
 * occupied vs. free platform bays, platform length ticks, and an amber overhang marker
 * when any serving train exceeds `maxLength`.
 * @param {{ occupied?: number, total?: number, maxLength?: number, overhang?: boolean|number }} [opts]
 * @returns {string}
 */
export function buildPlatformStripSvg({ occupied = 0, total = 0, maxLength = 0, overhang = false } = {}) {
  const tot = Math.max(0, Math.floor(Number(total) || 0));
  const occ = Math.max(0, Math.min(tot, Math.floor(Number(occupied) || 0)));
  const len = Math.max(0, Math.floor(Number(maxLength) || 0));
  const hasOverhang = Boolean(overhang);

  if (tot === 0) {
    return `<svg class="ui-svg-platforms" viewBox="0 0 72 16" width="72" height="16" role="img" aria-label="No rail platforms" xmlns="http://www.w3.org/2000/svg">`
      + `<rect x="0.5" y="0.5" width="71" height="15" rx="3" fill="${CHART_PALETTE.track}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
      + `<line x1="6" y1="8" x2="66" y2="8" stroke="${CHART_PALETTE.border}" stroke-width="1.2" stroke-dasharray="3 2"/>`
      + `</svg>`;
  }

  const shown = Math.min(tot, 8);
  const extra = tot - shown;
  const bayW = 20;
  const gap = 3;
  const padX = 3;
  const h = 18;
  const extraW = extra > 0 ? 18 : 0;
  const overhangW = hasOverhang ? 15 : 0;
  const w = padX * 2 + shown * bayW + Math.max(0, shown - 1) * gap + extraW + overhangW;

  const ticks = Math.min(Math.max(1, len), 6);
  let body = '';

  for (let i = 0; i < shown; i++) {
    const isOcc = i < occ;
    const x = padX + i * (bayW + gap);
    const strokeCol = isOcc ? (hasOverhang ? CHART_PALETTE.warn : CHART_PALETTE.good) : CHART_PALETTE.border;
    const fillCol = isOcc ? (hasOverhang ? CHART_PALETTE.warn : CHART_PALETTE.good) : CHART_PALETTE.track;
    body += `<rect x="${x}" y="2" width="${bayW}" height="${h - 4}" rx="2.5" fill="${fillCol}" fill-opacity="${isOcc ? '0.22' : '1'}" stroke="${strokeCol}" stroke-width="1"/>`;

    // Platform length sleeper ticks
    const tickSpan = bayW - 6;
    for (let t = 0; t < ticks; t++) {
      const tx = ticks === 1 ? x + bayW / 2 : x + 3 + (t / (ticks - 1)) * tickSpan;
      body += `<line x1="${tx.toFixed(1)}" y1="4.5" x2="${tx.toFixed(1)}" y2="${h - 4.5}" stroke="${isOcc ? strokeCol : CHART_PALETTE.muted}" stroke-width="0.8" opacity="${isOcc ? '0.55' : '0.45'}"/>`;
    }

    // Occupied train bar inside bay
    if (isOcc) {
      const trainCol = hasOverhang ? CHART_PALETTE.warn : CHART_PALETTE.good;
      body += `<rect x="${x + 2.5}" y="6" width="${bayW - 5}" height="${h - 12}" rx="1.5" fill="${trainCol}"/>`;
    }
  }

  let cursorX = padX + shown * bayW + Math.max(0, shown - 1) * gap;
  if (extra > 0) {
    body += `<text x="${cursorX + 4}" y="12.5" font-size="9" font-weight="700" fill="${CHART_PALETTE.muted}">+${extra}</text>`;
    cursorX += extraW;
  }

  if (hasOverhang) {
    const ox = cursorX + 3;
    body += `<g data-role="overhang-marker">`
      + `<polygon points="${ox + 5.5},2.5 ${ox + 11},14.5 ${ox},14.5" fill="${CHART_PALETTE.warn}" stroke="${CHART_PALETTE.bg}" stroke-width="0.8"/>`
      + `<line x1="${ox + 5.5}" y1="6.5" x2="${ox + 5.5}" y2="10.5" stroke="${CHART_PALETTE.bg}" stroke-width="1.3" stroke-linecap="round"/>`
      + `<circle cx="${ox + 5.5}" cy="12.6" r="0.85" fill="${CHART_PALETTE.bg}"/>`
      + `<title>${escSvg(`Train exceeds max platform length (${len}t)`)}</title>`
      + `</g>`;
  }

  const aria = `Platforms ${occ}/${tot}, max length ${len}${hasOverhang ? ', overhang warning' : ''}`;
  return `<svg class="ui-svg-platforms" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escSvg(aria)}" xmlns="http://www.w3.org/2000/svg">`
    + body
    + `</svg>`;
}

/**
 * Summarize waiting cargo transfer share and capacity pressure against MAX_WAITING (pure, read-only).
 * @param {any[]|number|undefined} packets
 * @returns {{total:number, transfer:number, transferPct:number, capPct:number, nearCap:boolean}}
 */
export function cargoPressureSummary(packets) {
  const total = packetTotal(packets);
  let transfer = 0;
  if (Array.isArray(packets)) {
    for (const p of packets) {
      if (p && p.xfer === true) transfer += p.amount || 0;
    }
  }
  const transferPct = total > 0 ? Math.round((transfer / total) * 100) : 0;
  const capPct = Math.min(100, Math.round((total / MAX_WAITING) * 100));
  return { total, transfer, transferPct, capPct, nearCap: capPct >= 80 };
}

/**
 * Classify a serving vehicle's live status relative to a station (docked/loading vs signal-blocked vs default).
 * @param {any} state
 * @param {any} v
 * @param {any} st
 * @returns {{code:'docked'|'signal_blocked'|string, label:string}}
 */
export function vehicleServingStatus(state, v, st) {
  if (!v) return { code: 'unknown', label: 'unknown' };
  const onStation = !!(st && Array.isArray(st.tiles) && st.tiles.some((t) => t.x === v.tx && t.y === v.ty));
  if (v.state === 'loading' && onStation) {
    return { code: 'docked', label: 'docked · loading' };
  }
  if (v.kind === 'train' && ((v.blockedBy === -1 && (v.blockedTicks || 0) > 0) || (v.blockedTicks || 0) >= TICKS_PER_DAY / 2)) {
    return { code: 'signal_blocked', label: 'signal-blocked' };
  }
  return { code: v.state || 'running', label: v.state || 'running' };
}

/**
 * Rating colour (red -> yellow -> green).
 * @param {number} r 0..100
 * @returns {string}
 */
function ratingColor(r) {
  return r < 35 ? '#ef4444' : r < 60 ? '#f59e0b' : '#22c55e';
}

/** Airport station: has a tile of an airport footprint (kind 'airport'). */
function isAirport(st) {
  return !!(st.kinds && st.kinds.airport) || (st.tiles || []).some((t) => t.kind === 'airport');
}

/**
 * @param {import('../../core/app.js').App} app
 * @param {number} id station id
 */
export function openStation(app, id) {
  app.selectStation(id);
  return app.wm.open('station:' + id, {
    title: 'Station',
    width: 330,
    onClose: () => { if (app.selectedStationId === id) app.selectStation(null); },
    build(body, win) {
      const kinds = el('div.muted');
      const catchLine = el('div.muted');
      const platformText = el('span');
      const platformStrip = el('span.ui-diagram-box', { dataset: { role: 'platform-strip' } });
      const platformLine = el('div.muted.small.ui-platform-strip', null, platformText, platformStrip);
      platformLine.hidden = true;
      const cargoList = el('div.list');
      const noSource = el('div.muted.small', { text: 'No cargo produced here yet — place the stop near an industry or houses', style: { fontStyle: 'italic' } });
      noSource.hidden = true;
      const accepts = el('div.chips');
      const vehList = el('div.list');
      // B1: airports with an air depot (hangar, or a heliport's helipad) get Open hangar / Buy aircraft
      const hangarRow = el('div.btn-row');
      hangarRow.hidden = true;
      let hangarSig = '';
      let hangarIdx = 0;
      const cdVia = el('div.list');
      const moveSignBtn = el('button.btn', { type: 'button', text: 'Move sign…', onclick: () => {
        const st = app.findStation(id);
        if (!st || !isLocalOwner(app, st) || !st.tiles || st.tiles.length < 2) return;
        const cur = st.signTile || { x: st.x, y: st.y };
        const idx = st.tiles.findIndex((t) => t.x === cur.x && t.y === cur.y);
        const next = st.tiles[(idx + 1) % st.tiles.length];
        const r = app.game.moveStationSign(id, next.x, next.y);
        if (!r || !r.ok) app.toast(r ? r.error : 'Failed', 'bad');
        app.wm.updateAll();
      } });
      const renameBtn = el('button.btn', { type: 'button', text: 'Rename…', onclick: () => {
        const st = app.findStation(id);
        if (st && isLocalOwner(app, st)) openRename(app, 'station', id);
      } });
      body.append(kinds, catchLine, platformLine, heading('Waiting cargo & rating'), cargoList, cdVia, noSource, heading('Accepts'), accepts, heading('Vehicles serving'), vehList,
        hangarRow,
        el('div.btn-row', null, moveSignBtn, el('button.btn', { type: 'button', text: 'Center view', onclick: () => {
          const st = app.findStation(id);
          if (st) app.centerOn(st.x, st.y);
        } }), renameBtn));
      // airport stations: Close airport / Open airport (OpenTTD WID_SV_CLOSE_AIRPORT, station_gui.cpp:1469)
      const closeBtn = el('button.btn', { type: 'button', text: 'Close airport', onclick: () => {
        const st = app.findStation(id);
        if (!st || !isLocalOwner(app, st)) return;
        const r = app.game.setAirportClosed(id, !st.airportClosed);
        if (!r || !r.ok) app.toast(r ? r.error : 'Failed', 'bad');
        app.wm.updateAll();
      } });
      closeBtn.hidden = true;
      body.append(el('div.btn-row', null, closeBtn));
      let accSig = '';
      return () => {
        const st = app.findStation(id);
        if (!st) { win.close(); return; }
        const owned = isLocalOwner(app, st);
        win.setTitle(st.name + (st.airportClosed ? ' (closed)' : ''));
        moveSignBtn.hidden = !owned;
        renameBtn.hidden = !owned;
        closeBtn.hidden = !owned || !isAirport(st);
        if (!closeBtn.hidden) closeBtn.textContent = st.airportClosed ? 'Open airport' : 'Close airport';
        const k = st.kinds || {};
        const airport = k.airport || isAirport(st);
        setText(kinds, airport ? `Airport · ${st.tiles.length} tile(s)` : ['rail', 'bus', 'truck'].filter((x) => k[x]).map((x) => (x === 'rail' ? 'Rail' : x === 'bus' ? 'Bus' : 'Truck')).join(' · ') + ` station · ${st.tiles.length} tile(s)`);
        // radius = what the catchment code uses (airports per type, docks their own radius)
        const radius = (st.tiles || []).reduce((m, t) => Math.max(m, catchRadius(app.game.state, t)), 0);
        const railLike = (st.tiles || []).some((t) => ['rail', 'bus', 'truck'].includes(t.kind));
        if (railLike && !airport) {
          const sk = (st.tiles || []).find((t) => t.style);
          const kindKey = ['rail', 'bus', 'truck'].find((x) => k[x]) || 'rail';
          const styleName = sk ? styleById(sk.kind, sk.style).name : styleById(kindKey, null).name;
          setText(catchLine, `Style: ${styleName} · catchment radius ${radius}`);
        } else {
          setText(catchLine, `Catchment radius ${radius}`);
        }
        const vs = app.game.state.vehicles.filter((v) => v.orders && v.orders.some((o) => o.stationId === id));
        const plat = stationPlatformSummary(app.game.state, st, vs);
        if (plat.totalPlatforms > 0) {
          platformLine.hidden = false;
          const overhangText = plat.overhangCount > 0
            ? ` · Overhang (${plat.overhangCount})`
            : '';
          setText(platformText, `Platforms: ${plat.occupiedPlatforms}/${plat.totalPlatforms} · max ${plat.maxLength}t${overhangText}`);
          const stripSvg = buildPlatformStripSvg({
            occupied: plat.occupiedPlatforms,
            total: plat.totalPlatforms,
            maxLength: plat.maxLength,
            overhang: plat.overhangCount > 0,
          });
          if (platformStrip._svg !== stripSvg) {
            platformStrip._svg = stripSvg;
            platformStrip.innerHTML = stripSvg;
          }
          platformLine.style.color = plat.overhangCount > 0 ? '#f59e0b' : '';
          platformLine.title = plat.overhangCount > 0
            ? plat.overhangVehicles.map((o) => `${o.name}: ${o.warning}`).join('\n')
            : '';
        } else {
          platformLine.hidden = true;
        }
        const ids = new Set([...Object.keys(st.cargo || {}), ...Object.keys(st.rating || {})]);
        const rows = Array.from(ids).map((c) => ({
          c,
          packets: st.cargo && st.cargo[c],
          n: packetTotal(st.cargo && st.cargo[c]),
          r: st.rating ? st.rating[c] : undefined,
        }));
        listOrEmpty(cargoList, rows, (r) => r.c,
          (r) => el('div.cargo-row', null,
            cargoChip(r.c),
            el('span.mono.num'),
            bar(0),
            el('span.mono.pct'),
            el('span.muted.small.pressure.ui-gauge-row', null,
              el('span.pressure-bar.ui-diagram-box', { dataset: { role: 'cargo-pressure-bar' } }),
              el('span.pressure-text'),
            ),
          ),
          (row, r) => {
            const [, n, b, p, pr] = /** @type {any} */ (row.children);
            const pressure = cargoPressureSummary(r.packets);
            setText(n, num(r.n));
            const rating = typeof r.r === 'number' ? r.r : 0;
            setBar(b, rating / 100, ratingColor(rating));
            setText(p, typeof r.r === 'number' ? Math.round(rating) + '%' : '—');
            if (pr) {
              const barBox = pr.children[0];
              const prTxt = pr.children[1];
              if (pressure.total > 0) {
                const parts = [`${pressure.capPct}% cap`];
                if (pressure.transfer > 0) parts.push(`${pressure.transferPct}% xfer`);
                if (prTxt) setText(prTxt, parts.join(' · '));
                else setText(pr, parts.join(' · '));
                if (barBox) {
                  const localAmt = Math.max(0, pressure.total - pressure.transfer);
                  const xferAmt = Math.max(0, pressure.transfer);
                  const localCol = pressure.capPct >= 95
                    ? CHART_PALETTE.bad
                    : (pressure.nearCap ? CHART_PALETTE.warn : CHART_PALETTE.info);
                  const xferCol = pressure.nearCap ? CHART_PALETTE.bad : CHART_PALETTE.purple;
                  const pSvg = stackedBarSvg({
                    segments: [
                      { label: 'Local', value: localAmt, color: localCol },
                      { label: 'Transfer', value: xferAmt, color: xferCol },
                    ],
                    total: MAX_WAITING,
                    width: 84,
                    height: 8,
                    ariaLabel: `Waiting cargo ${pressure.capPct}% of capacity`,
                  });
                  if (barBox._svg !== pSvg) {
                    barBox._svg = pSvg;
                    barBox.innerHTML = pSvg;
                  }
                }
                pr.classList.toggle('is-warn', Boolean(pressure.nearCap));
                pr.style.color = '';
              } else {
                if (prTxt) setText(prTxt, '');
                else setText(pr, '');
                if (barBox) {
                  barBox._svg = '';
                  barBox.innerHTML = '';
                }
                pr.classList.remove('is-warn');
                pr.style.color = '';
              }
            }
            // breakdown computed on hover only (it scans vehicles), not on every refresh tick
            row._ratingFor = () => ratingTooltip(stationCargoRatingDetail(app.game.state, st, r.c), cargoName(r.c));
            if (!row._ratingHover) {
              row._ratingHover = true;
              row.addEventListener('mouseenter', () => { if (row._ratingFor) row.title = row._ratingFor(); });
            }
          }, 'No cargo yet');
        // cargodist (setting on): passengers / mail waiting here, grouped by the next hop they ride to
        cdVia.textContent = '';
        const cdOn = app.game.state.settings && app.game.state.settings.cargodist && app.game.state.settings.cargodist !== 'off';
        if (cdOn) {
          const hopColors = [
            CHART_PALETTE.info,
            CHART_PALETTE.teal,
            CHART_PALETTE.accent,
            CHART_PALETTE.purple,
            CHART_PALETTE.good,
            CHART_PALETTE.warn,
          ];
          for (const c of ['PASS', 'MAIL']) {
            const viaRows = viaBreakdown(app.game.state, st, c);
            if (!viaRows.length) continue;
            cdVia.append(el('div.muted.small', { text: cargoName(c) + ' by next hop:' }));
            const segments = viaRows.map((r, idx) => {
              const name = r.via == null ? 'any vehicle' : (app.findStation(r.via) ? app.findStation(r.via).name : 'station ' + r.via);
              return { label: name, value: Number(r.amount) || 0, color: hopColors[idx % hopColors.length] };
            });
            const hopBar = svgNode(
              stackedBarSvg({
                segments,
                width: 220,
                height: 9,
                ariaLabel: `${cargoName(c)} next-hop distribution`,
              }),
              'ui-diagram-box',
              'div',
            );
            hopBar.dataset.role = 'cargodist-hop-bar';
            hopBar.style.margin = '2px 0 4px';
            cdVia.append(hopBar);
            for (const r of viaRows) {
              const name = r.via == null ? 'any vehicle' : (app.findStation(r.via) ? app.findStation(r.via).name : 'station ' + r.via);
              cdVia.append(el('div.small.mono', { text: `  via ${name}: ${num(r.amount)}` }));
            }
          }
        }
        // muted hint: a bus/truck stop nobody supplies yet (no waiting cargo, no rating)
        noSource.hidden = !(rows.length === 0 && (k.bus || k.truck) && !k.rail && !airport);
        const acc = Object.keys(st.accepts || {}).filter((c) => st.accepts[c]);
        const sig = acc.join(',');
        if (sig !== accSig) {
          accSig = sig;
          accepts.textContent = '';
          if (!acc.length) accepts.appendChild(el('span.empty', { text: 'Nothing' }));
          for (const c of acc) accepts.appendChild(cargoChip(c));
        }
        // air depots on this station's tiles (hangar or helipad; international airports have two hangars)
        const depotIds = [];
        for (const t of st.tiles || []) {
          const tt = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
          const did = tt && tt.building && tt.building.depotId != null && tt.building.kind !== 'rail' ? tt.building.depotId : null;
          if (did != null && !depotIds.includes(did) && (app.findDepot(did) || {}).kind === 'air') depotIds.push(did);
        }
        if (depotIds.length) {
          const sig = depotIds.join(',');
          if (hangarSig !== sig) {
            hangarSig = sig;
            hangarIdx = 0;
            hangarRow.textContent = '';
            const label = () => (depotIds.length > 1 ? `Open hangar (${(hangarIdx % depotIds.length) + 1}/${depotIds.length})` : 'Open hangar');
            const openBtn = el('button.btn', { type: 'button', text: label(), onclick: () => {
              const did = depotIds[hangarIdx % depotIds.length];
              hangarIdx = (hangarIdx + 1) % depotIds.length; // next click opens the next hangar
              openBtn.textContent = label();
              app.open('depot', did);
            } });
            hangarRow.append(openBtn,
              el('button.btn.primary', { type: 'button', text: 'Buy aircraft…', onclick: () => app.open('buyVehicle', depotIds[hangarIdx % depotIds.length]) }));
          }
          hangarRow.hidden = !owned;
        } else {
          hangarSig = '';
          hangarRow.hidden = true;
        }
        listOrEmpty(vehList, vs, (v) => v.id,
          (v) => el('button.list-row', { type: 'button', onclick: () => app.open('vehicle', v.id) }, el('span.name'), el('span.muted.state')),
          (row, v) => {
            const status = vehicleServingStatus(app.game.state, v, st);
            const warn = platformWarning(app.game.state, v, st);
            setText(row.firstChild, v.name);
            setText(row.lastChild, `${status.label}${warn ? ' · overhang' : ''} · ${cargoName(v.cargoId)}`);
            row.lastChild.style.color = status.code === 'signal_blocked' ? '#ef4444' : status.code === 'docked' ? '#22c55e' : '';
          });
      };
    },
  });
}
