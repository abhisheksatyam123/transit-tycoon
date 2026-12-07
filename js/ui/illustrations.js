/**
 * Pure-code SVG UI illustrations for intuitive gameplay (zero raster files, crisp at any DPR).
 * Styled in the warm "Railhead Dispatch" railway enamel & brass palette.
 * Provides:
 *  - Title screen hero banner (`titleHeroSvg`)
 *  - Side-profile vehicle illustrations for Buy Vehicle & Vehicle Detail (`vehicleIllustrationSvg`)
 *  - Mini visual diagrams for Quick-Start onboarding steps (`quickStartStepSvg`)
 *  - Compact cargo icons (`cargoIconSvg`)
 */

/** Escape text for safe SVG inclusion. */
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Rich stylized city-transit hero banner (360x104) for the Title Menu.
 * @returns {string} inline SVG markup
 */
export function titleHeroSvg() {
  return `<svg class="tm-hero-svg" viewBox="0 0 360 104" width="360" height="104" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="ttSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#181613"/>
      <stop offset="55%" stop-color="#2c221b"/>
      <stop offset="100%" stop-color="#5c361e"/>
    </linearGradient>
    <linearGradient id="ttWater" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#263138" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#181613"/>
    </linearGradient>
    <linearGradient id="ttTrain" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#e3dac7"/>
      <stop offset="82%" stop-color="#f3ede0"/>
      <stop offset="100%" stop-color="#e0a12b"/>
    </linearGradient>
  </defs>
  <rect width="360" height="104" rx="10" fill="url(#ttSky)"/>
  <!-- Sunset glow & subtle stars -->
  <circle cx="292" cy="34" r="26" fill="#d94826" opacity="0.2"/>
  <circle cx="292" cy="34" r="14" fill="#e0a12b" opacity="0.38"/>
  <circle cx="48" cy="18" r="1" fill="#f3ede0" opacity="0.7"/>
  <circle cx="112" cy="14" r="1.2" fill="#f3ede0" opacity="0.55"/>
  <circle cx="194" cy="12" r="1" fill="#f3ede0" opacity="0.6"/>
  <circle cx="250" cy="16" r="1.1" fill="#f2c66d" opacity="0.72"/>
  <!-- Distant skyline -->
  <g fill="#181613" opacity="0.92">
    <rect x="14" y="42" width="22" height="38" rx="1"/>
    <rect x="40" y="30" width="28" height="50" rx="1"/>
    <rect x="72" y="48" width="20" height="32" rx="1"/>
    <rect x="102" y="24" width="24" height="56" rx="1"/>
    <rect x="130" y="38" width="32" height="42" rx="1"/>
    <rect x="218" y="34" width="26" height="46" rx="1"/>
    <rect x="248" y="20" width="22" height="60" rx="1"/>
    <rect x="274" y="40" width="30" height="40" rx="1"/>
    <rect x="310" y="32" width="28" height="48" rx="1"/>
  </g>
  <!-- Lit city windows -->
  <g fill="#f2c66d" opacity="0.78">
    <rect x="46" y="36" width="3" height="3"/><rect x="53" y="36" width="3" height="3"/><rect x="60" y="36" width="3" height="3"/>
    <rect x="46" y="44" width="3" height="3"/><rect x="60" y="44" width="3" height="3"/>
    <rect x="108" y="30" width="3" height="3"/><rect x="116" y="30" width="3" height="3"/>
    <rect x="108" y="38" width="3" height="3"/><rect x="116" y="46" width="3" height="3"/>
    <rect x="253" y="27" width="3" height="3"/><rect x="261" y="27" width="3" height="3"/>
    <rect x="253" y="35" width="3" height="3"/><rect x="261" y="43" width="3" height="3"/>
    <rect x="316" y="38" width="3" height="3"/><rect x="325" y="38" width="3" height="3"/>
  </g>
  <!-- Water & reflection -->
  <rect x="0" y="76" width="360" height="28" fill="url(#ttWater)"/>
  <path d="M18 88h34M92 92h44M178 86h52M264 91h46M322 85h24" stroke="#e0a12b" stroke-width="1.1" stroke-linecap="round" opacity="0.36"/>
  <!-- Arched rail viaduct & catenary -->
  <path d="M0 68H360" stroke="#4a4238" stroke-width="4"/>
  <path d="M0 70H360" stroke="#a69882" stroke-width="1"/>
  <path d="M18 76a22 10 0 0 1 44 0M84 76a22 10 0 0 1 44 0M150 76a22 10 0 0 1 44 0M216 76a22 10 0 0 1 44 0M282 76a22 10 0 0 1 44 0" fill="none" stroke="#2e2822" stroke-width="3"/>
  <!-- Overhead catenary wire & masts -->
  <g stroke="#6e6253" stroke-width="1.2">
    <path d="M40 66V47h8M124 66V47h8M208 66V47h8M292 66V47h8"/>
  </g>
  <path d="M0 49Q42 52 84 49T168 49T252 49T360 49" fill="none" stroke="#b8ab97" stroke-width="0.9" opacity="0.72"/>
  <!-- High-speed electric train crossing viaduct -->
  <g transform="translate(88, 53)">
    <!-- Headlight cone -->
    <polygon points="158,8 192,2 192,15" fill="#f6d88b" opacity="0.3"/>
    <!-- Coach 1 -->
    <rect x="0" y="2" width="48" height="11" rx="2.5" fill="#dfd6c3"/>
    <rect x="0" y="8.5" width="48" height="2.2" fill="#d94826"/>
    <g fill="#181613"><rect x="6" y="4.5" width="7" height="3" rx="0.8"/><rect x="16" y="4.5" width="7" height="3" rx="0.8"/><rect x="26" y="4.5" width="7" height="3" rx="0.8"/><rect x="36" y="4.5" width="7" height="3" rx="0.8"/></g>
    <!-- Coach 2 -->
    <rect x="51" y="2" width="48" height="11" rx="2.5" fill="#f3ede0"/>
    <rect x="51" y="8.5" width="48" height="2.2" fill="#d94826"/>
    <g fill="#181613"><rect x="57" y="4.5" width="7" height="3" rx="0.8"/><rect x="67" y="4.5" width="7" height="3" rx="0.8"/><rect x="77" y="4.5" width="7" height="3" rx="0.8"/><rect x="87" y="4.5" width="7" height="3" rx="0.8"/></g>
    <!-- Lead electric locomotive -->
    <path d="M102 2h44c6 0 11 4.5 13 9.5v1.5H102Z" fill="url(#ttTrain)"/>
    <path d="M102 8.5h55l1 2.2H102Z" fill="#d94826"/>
    <path d="M139 4h8l5 4h-13Z" fill="#181613"/>
    <rect x="108" y="4.5" width="8" height="3" rx="0.8" fill="#181613"/>
    <rect x="120" y="4.5" width="8" height="3" rx="0.8" fill="#181613"/>
    <!-- Pantograph & warm brass arc spark -->
    <path d="M114 2l5-5-4-3h10" fill="none" stroke="#b8ab97" stroke-width="1.2"/>
    <circle cx="120" cy="-4" r="2.2" fill="#e0a12b" opacity="0.88"/>
    <!-- Headlight dot -->
    <circle cx="157" cy="9" r="1.6" fill="#f6d88b"/>
  </g>
</svg>`;
}

/**
 * Pure-code SVG side-profile illustration (124x56) for any vehicle model (train, wagon, bus,
 * tram, truck, ship, aircraft, or helicopter).
 * @param {any} model model record from MODEL_BY_ID
 * @param {{accent?:string, wagonCount?:number}} [opts]
 * @returns {string} inline SVG markup
 */
export function vehicleIllustrationSvg(model, opts = {}) {
  const m = model || {};
  const kind = m.kind || 'bus';
  const name = String(m.name || m.id || '');
  const accent = opts.accent || '#e0a12b';
  const isMaglev = m.railType === 3 || m.traction === 'maglev' || /maglev/i.test(name);
  const isMono = m.railType === 2 || m.traction === 'monorail' || /monorail/i.test(name);
  const isElec = m.traction === 'electric';
  const isSteam = kind === 'engine' && /steam/i.test(name);

  let art = '';
  if (kind === 'engine') {
    if (isMaglev || isMono) {
      const glow = isMaglev ? '#5a86a8' : '#e0a12b';
      const trim = isMaglev ? '#e0a12b' : '#d94826';
      art = `
        <rect x="8" y="44" width="108" height="4" rx="2" fill="#3a332b"/>
        <rect x="16" y="41" width="92" height="2.5" rx="1.2" fill="${glow}" opacity="0.8"/>
        <path d="M18 22h68c12 0 21 7 24 16H18Z" fill="#f3ede0"/>
        <path d="M18 32h90l2 3.5H18Z" fill="${glow}"/>
        <path d="M18 31h89l0.6 1.2H18Z" fill="${trim}"/>
        <path d="M78 25h14l8 6H78Z" fill="#181613"/>
        <g fill="#181613"><rect x="26" y="25" width="11" height="5" rx="1.2"/><rect x="41" y="25" width="11" height="5" rx="1.2"/><rect x="56" y="25" width="11" height="5" rx="1.2"/></g>
        <circle cx="107" cy="34" r="2" fill="#f6d88b"/>`;
    } else if (isSteam) {
      art = `
        <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
        <!-- Steam wisps -->
        <circle cx="88" cy="11" r="4" fill="#d9d0be" opacity="0.58"/>
        <circle cx="79" cy="9" r="5" fill="#f3ede0" opacity="0.42"/>
        <circle cx="68" cy="8" r="3.5" fill="#f3ede0" opacity="0.28"/>
        <!-- Cab & Boiler -->
        <rect x="20" y="18" width="24" height="22" rx="2" fill="#9e2f16"/>
        <rect x="18" y="16" width="28" height="3" rx="1" fill="#4a4238"/>
        <rect x="25" y="22" width="12" height="7" rx="1" fill="#f2c66d"/>
        <rect x="44" y="22" width="52" height="16" rx="3" fill="#29241f"/>
        <rect x="64" y="17" width="10" height="6" rx="3" fill="#e0a12b"/>
        <rect x="85" y="14" width="6" height="9" rx="1" fill="#3a332b"/>
        <polygon points="96,38 106,43 96,43" fill="#786b5c"/>
        <!-- Driving wheels & coupling rod -->
        <g fill="#d94826" stroke="#f3ede0" stroke-width="1.4">
          <circle cx="32" cy="41" r="4.5"/><circle cx="54" cy="41" r="5.5"/><circle cx="70" cy="41" r="5.5"/><circle cx="88" cy="42" r="3.8"/>
        </g>
        <path d="M52 41h20" stroke="#e0a12b" stroke-width="1.8" stroke-linecap="round"/>`;
    } else if (isElec) {
      art = `
        <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
        <path d="M6 9h112" stroke="#9e907c" stroke-width="1" stroke-dasharray="3 2"/>
        <!-- Pantograph -->
        <path d="M40 19l8-6-6-4h16" fill="none" stroke="#b8ab97" stroke-width="1.5"/>
        <circle cx="50" cy="9" r="2.2" fill="#e0a12b"/>
        <!-- Body -->
        <path d="M22 20h74c6 0 10 5 11 12v8H20v-8c0-6 2-12 2-12Z" fill="#f3ede0"/>
        <rect x="20" y="31" width="87" height="4" fill="#d94826"/>
        <path d="M88 23h10l5 6H88Z" fill="#181613"/>
        <g fill="#181613"><rect x="30" y="24" width="12" height="5" rx="1"/><rect x="46" y="24" width="12" height="5" rx="1"/><rect x="62" y="24" width="12" height="5" rx="1"/></g>
        <g fill="#3a332b" stroke="#b8ab97" stroke-width="1.2">
          <circle cx="34" cy="42" r="3.8"/><circle cx="46" cy="42" r="3.8"/><circle cx="80" cy="42" r="3.8"/><circle cx="92" cy="42" r="3.8"/>
        </g>
        <circle cx="105" cy="34" r="1.8" fill="#f6d88b"/>`;
    } else {
      // Diesel locomotive
      art = `
        <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
        <rect x="20" y="20" width="84" height="20" rx="3" fill="#e0a12b"/>
        <rect x="20" y="31" width="84" height="4" fill="#26211c"/>
        <rect x="78" y="17" width="24" height="15" rx="2" fill="#b87a1c"/>
        <rect x="86" y="20" width="12" height="7" rx="1" fill="#181613"/>
        <g stroke="#6e4414" stroke-width="1.2"><path d="M30 24v5M35 24v5M40 24v5M45 24v5M50 24v5"/></g>
        <g fill="#3a332b" stroke="#b8ab97" stroke-width="1.2">
          <circle cx="34" cy="42" r="3.8"/><circle cx="46" cy="42" r="3.8"/><circle cx="78" cy="42" r="3.8"/><circle cx="90" cy="42" r="3.8"/>
        </g>
        <circle cx="103" cy="33" r="1.8" fill="#f6d88b"/>`;
    }
  } else if (kind === 'wagon') {
    const isPass = (m.cargos || []).includes('PASS');
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <rect x="22" y="21" width="80" height="19" rx="2.5" fill="${isPass ? '#4d708a' : '#6e6253'}"/>
      ${isPass
        ? '<g fill="#f3ede0"><rect x="28" y="25" width="10" height="6" rx="1"/><rect x="42" y="25" width="10" height="6" rx="1"/><rect x="56" y="25" width="10" height="6" rx="1"/><rect x="70" y="25" width="10" height="6" rx="1"/><rect x="84" y="25" width="10" height="6" rx="1"/></g>'
        : '<path d="M26 21l6-5h60l6 5Z" fill="#3a332b"/><path d="M26 30h72" stroke="#b8ab97" stroke-width="1.2"/>'}
      <g fill="#3a332b" stroke="#b8ab97" stroke-width="1.2">
        <circle cx="36" cy="42" r="3.5"/><circle cx="48" cy="42" r="3.5"/><circle cx="76" cy="42" r="3.5"/><circle cx="88" cy="42" r="3.5"/>
      </g>`;
  } else if (kind === 'bus' || kind === 'tram') {
    const isTram = kind === 'tram';
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      ${isTram ? '<path d="M6 9h112" stroke="#b8ab97" stroke-width="1"/><path d="M56 18l6-5-4-4h10" fill="none" stroke="#b8ab97" stroke-width="1.4"/>' : ''}
      <rect x="22" y="18" width="80" height="22" rx="4" fill="${isTram ? '#2e9b63' : accent}"/>
      <rect x="22" y="31" width="80" height="3.5" fill="#f3ede0" opacity="0.88"/>
      <g fill="#181613"><rect x="28" y="22" width="12" height="7" rx="1.2"/><rect x="44" y="22" width="12" height="7" rx="1.2"/><rect x="60" y="22" width="12" height="7" rx="1.2"/><rect x="76" y="22" width="18" height="7" rx="1.2"/></g>
      <g fill="#26211c" stroke="#d9d0be" stroke-width="1.5"><circle cx="38" cy="41" r="4.5"/><circle cx="84" cy="41" r="4.5"/></g>
      <circle cx="100" cy="36" r="1.6" fill="#f6d88b"/>`;
  } else if (kind === 'ship') {
    art = `
      <path d="M8 43c12 3 22-3 34 0s22-3 34 0 22-3 34 0" fill="none" stroke="#5a86a8" stroke-width="1.8" opacity="0.78"/>
      <path d="M18 32h84l-8 10H24Z" fill="#d94826"/>
      <rect x="24" y="26" width="66" height="6" fill="#3a332b"/>
      <rect x="30" y="18" width="22" height="9" rx="1" fill="#f3ede0"/>
      <rect x="34" y="20" width="12" height="3.5" fill="#181613"/>
      <rect x="58" y="19" width="12" height="7" rx="1" fill="#e0a12b"/>
      <rect x="72" y="19" width="12" height="7" rx="1" fill="#2e9b63"/>`;
  } else if (kind === 'aircraft') {
    const isHeli = /heli|chopper|rotor/i.test(name);
    art = isHeli
      ? `<path d="M24 14h74M61 14v7" stroke="#d9d0be" stroke-width="2" stroke-linecap="round"/>
         <ellipse cx="62" cy="28" rx="22" ry="9" fill="#d94826"/>
         <path d="M62 21c10 0 18 3 19 7H62Z" fill="#181613"/>
         <path d="M40 28H20l-4-6" fill="none" stroke="#a69882" stroke-width="3" stroke-linecap="round"/>
         <path d="M46 40h32M52 36v4M72 36v4" stroke="#a69882" stroke-width="1.8"/>`
      : `<path d="M16 32h72c10 0 18-3 20-6-4-4-10-6-20-6H34l-14-9h-6l5 12Z" fill="#f3ede0"/>
         <path d="M48 28l-14 11h12l16-11Z" fill="#a69882"/>
         <path d="M26 28h72" stroke="#d94826" stroke-width="2"/>
         <path d="M90 23h8l4 3h-12Z" fill="#181613"/>`;
  } else {
    // Truck / road freight
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <rect x="20" y="18" width="54" height="22" rx="2" fill="#f3ede0"/>
      <rect x="20" y="29" width="54" height="3.5" fill="#e0a12b"/>
      <path d="M76 23h18l8 7v10H76Z" fill="#d94826"/>
      <path d="M82 26h10l5 4H82Z" fill="#181613"/>
      <g fill="#26211c" stroke="#d9d0be" stroke-width="1.5"><circle cx="34" cy="41" r="4.5"/><circle cx="62" cy="41" r="4.5"/><circle cx="88" cy="41" r="4.5"/></g>
      <circle cx="100" cy="36" r="1.6" fill="#f6d88b"/>`;
  }

  return `<svg class="ui-veh-svg" viewBox="0 0 124 56" width="124" height="56" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <rect width="124" height="56" rx="8" fill="#181613" fill-opacity="0.82"/>
  ${art}
</svg>`;
}

/**
 * Mini illustrated diagram thumbnail (36x24) for each Quick-Start Guide onboarding step.
 * @param {string} stepId
 * @returns {string} inline SVG markup
 */
export function quickStartStepSvg(stepId) {
  let inner = '';
  switch (stepId) {
    case 'build_track':
      inner = '<path d="M4 19Q18 19 32 5" stroke="#8c7f6e" stroke-width="4" fill="none"/><path d="M4 19Q18 19 32 5" stroke="#e0a12b" stroke-width="1.4" stroke-dasharray="3 2" fill="none"/>';
      break;
    case 'build_station':
      inner = '<path d="M5 19h26M8 19V11l10-5 10 5v8" stroke="#f3ede0" stroke-width="1.6" fill="none"/><rect x="13" y="13" width="10" height="6" rx="1" fill="#d94826"/>';
      break;
    case 'build_depot':
      inner = '<path d="M6 19V10l12-5 12 5v9" stroke="#e0a12b" stroke-width="1.6" fill="#2c2620"/><rect x="12" y="12" width="12" height="7" fill="#181613"/>';
      break;
    case 'buy_vehicle':
      inner = '<rect x="6" y="8" width="24" height="9" rx="2.5" fill="#d94826"/><rect x="9" y="10" width="7" height="3" fill="#181613"/><rect x="19" y="10" width="8" height="3" fill="#181613"/><circle cx="12" cy="18" r="2" fill="#f3ede0"/><circle cx="24" cy="18" r="2" fill="#f3ede0"/>';
      break;
    case 'set_orders':
      inner = '<circle cx="8" cy="12" r="3.5" fill="#e0a12b"/><circle cx="28" cy="12" r="3.5" fill="#2e9b63"/><path d="M12 12h11M20 9l3 3-3 3" stroke="#f3ede0" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
      break;
    case 'earn_income':
      inner = '<circle cx="13" cy="13" r="6" fill="#e0a12b"/><text x="13" y="16" text-anchor="middle" font-size="8" font-weight="700" fill="#181613">$</text><path d="M22 17l4-8 4 4" stroke="#2e9b63" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
      break;
    case 'build_civic':
      inner = '<rect x="7" y="8" width="12" height="12" rx="1.5" fill="#e0a12b"/><path d="M13 11v6M10 14h6" stroke="#181613" stroke-width="1.6"/><circle cx="26" cy="14" r="5" fill="#2e9b63"/><path d="M26 19v2" stroke="#7d4a21" stroke-width="2"/>';
      break;
    default:
      inner = '<rect x="5" y="5" width="26" height="14" rx="3" fill="#26211c" stroke="#e0a12b" stroke-width="1.2"/><text x="18" y="15" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0">⌘K</text>';
      break;
  }
  return `<svg class="qs-thumb-svg" viewBox="0 0 36 24" width="36" height="24" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="36" height="24" rx="5" fill="#181613" fill-opacity="0.82"/>${inner}</svg>`;
}

/**
 * Compact 16x16 SVG icon for a cargo id (PASS, MAIL, COAL, OIL, WOOD, STEL, GRAI, GOOD, FOOD, etc.).
 * @param {string} cargoId
 * @returns {string} inline SVG markup
 */
export function cargoIconSvg(cargoId) {
  const id = String(cargoId || '').toUpperCase();
  let inner = '<rect x="3" y="4" width="10" height="8" rx="1.5" fill="#e0a12b"/><path d="M3 8h10M8 4v8" stroke="#6e4414" stroke-width="1"/>';
  if (id === 'PASS') {
    inner = '<circle cx="8" cy="5.5" r="2.5" fill="#e0a12b"/><path d="M3.5 13.5c0-2.6 2-4 4.5-4s4.5 1.4 4.5 4Z" fill="#e0a12b"/>';
  } else if (id === 'MAIL') {
    inner = '<rect x="2.5" y="4" width="11" height="8" rx="1.2" fill="#f3ede0"/><path d="M3 4.5l5 4 5-4" fill="none" stroke="#4a4238" stroke-width="1.2"/>';
  } else if (id === 'COAL' || id === 'IORE') {
    inner = `<polygon points="3,12 5,6 9,4 13,7 12,12" fill="${id === 'COAL' ? '#3a3530' : '#b85322'}"/>`;
  } else if (id === 'OIL' || id === 'PETR') {
    inner = '<path d="M8 2.5C5.5 6 4 8.2 4 10a4 4 0 0 0 8 0c0-1.8-1.5-4-4-7.5Z" fill="#29241f" stroke="#a69882" stroke-width="0.9"/>';
  } else if (id === 'WOOD') {
    inner = '<rect x="2.5" y="5" width="11" height="3" rx="1.5" fill="#8c4a1c"/><rect x="2.5" y="9" width="11" height="3" rx="1.5" fill="#b56527"/>';
  } else if (id === 'GRAI' || id === 'FOOD') {
    inner = `<circle cx="8" cy="9" r="4" fill="${id === 'FOOD' ? '#2e9b63' : '#e0a12b'}"/><path d="M8 5V2.5M8 4l2.5-1.5" stroke="#8fd1a8" stroke-width="1.2" stroke-linecap="round"/>`;
  } else if (id === 'VALU') {
    inner = '<polygon points="8,2.5 13,7 8,13.5 3,7" fill="#e0a12b" stroke="#f3ede0" stroke-width="0.9"/>';
  }
  return `<svg class="ui-cargo-svg" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
}

/**
 * Helper: safely create a DOM wrapper span containing inline SVG markup (compatible with both real DOM and mock FakeNode).
 */
export function svgBox(className, markup) {
  const node = typeof document !== 'undefined' ? document.createElement('span') : null;
  if (!node) return null;
  node.className = className;
  if ('innerHTML' in node) node.innerHTML = markup;
  return node;
}

export { esc };
