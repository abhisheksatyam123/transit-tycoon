/**
 * Pure-code SVG UI illustrations for intuitive gameplay (zero raster files, crisp at any DPR).
 * Styled in the warm "Railhead Dispatch" railway enamel & brass palette.
 * Provides:
 *  - Title screen hero banner (`titleHeroSvg`)
 *  - Side-profile vehicle illustrations for Buy Vehicle & Vehicle Detail (`vehicleIllustrationSvg`)
 *  - Mini visual diagrams for Quick-Start onboarding steps (`quickStartStepSvg`)
 *  - Annotated horizontal schematics for Help & Getting Started (`helpDiagramSvg`)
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
  const m = typeof model === 'string' ? { id: model } : (model || {});
  const kind = m.kind || 'bus';
  const name = String(m.name || m.id || '');
  const accent = opts.accent || '#e0a12b';
  const id = String(m.id || m.vehicleType || '');
  const isTracklayer = id === 'tracklayer_edk' || m.role === 'rail_tracklayer' || /tracklayer|edk-?300/i.test(name);
  const isCatenaryCar = id === 'catenary_car' || m.role === 'rail_catenary' || /catenary/i.test(name);
  const isMaglev = m.railType === 3 || m.traction === 'maglev' || /maglev/i.test(name);
  const isAiMaglev = id === 'eng_ai_maglev' || (/neural/i.test(name) && isMaglev);
  const isMono = m.railType === 2 || m.traction === 'monorail' || /monorail/i.test(name);
  const isElec = m.traction === 'electric';
  const isSteam = kind === 'engine' && /steam/i.test(name);
  const isRoboPod = id === 'bus_robo_pod' || (kind === 'bus' && (m.autonomous || /robo/i.test(name)));
  const isRoboHauler = id === 'trk_robo_hauler' || (kind === 'truck' && (m.autonomous || /robo/i.test(name)));
  const isEvtol = id === 'air_evtol_taxi' || id === 'air_cargo_drone' || m.shape === 'evtol' || m.shape === 'drone' || /evtol|drone/i.test(name);
  const isMetro = kind === 'metro' || id === 'eng_metro_emu' || Boolean(m.metroLine) || (kind !== 'tram' && /metro/i.test(id + ' ' + name));
  const isTrolley = m.livery === 'trolley' || /trolley/i.test(id + ' ' + name);
  const isSemi = id === 'trk_container_semi' || id === 'trk_artic' || m.body === 'semi' || /semi/i.test(id + ' ' + name);
  const isConstruction = ['track_layer', 'tamper', 'excavator', 'bulldozer', 'paver', 'roller', 'crane', 'robo_paver', 'robo_crane', 'pile_driver'].includes(id)
    || ['paving', 'rolling', 'hoisting', 'laying_rail', 'tamping', 'excavating', 'piling'].includes(m.anim);

  let art = '';
  if (isTracklayer) {
    // EDK-300 Tracklayer Crane: heavy rail flatcar, blue/enamel cab, amber lattice crane boom & hoisted track panel
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <!-- Flatcar chassis & coupler -->
      <rect x="14" y="34" width="66" height="6" rx="1.5" fill="#3a332b"/>
      <rect x="14" y="35.5" width="66" height="2" fill="#e0a12b"/>
      <!-- Counterweight & operator cab -->
      <rect x="16" y="21" width="16" height="13" rx="1.5" fill="#4a4238"/>
      <rect x="32" y="18" width="26" height="16" rx="2" fill="#2563eb" stroke="#93c5fd" stroke-width="0.8"/>
      <rect x="44" y="21" width="11" height="6.5" rx="1" fill="#181613"/>
      <circle cx="40" cy="16.5" r="1.8" fill="#e0a12b"/>
      <!-- Heavy brass/amber crane boom extending forward -->
      <path d="M52 24L104 12L107 15L58 29Z" fill="#e0a12b" stroke="#6e4414" stroke-width="0.9"/>
      <path d="M64 23l6-5M76 20l6-5M88 17l6-4" stroke="#181613" stroke-width="1"/>
      <!-- Hoist cables & prefabricated track panel -->
      <path d="M98 15v15M104 14v16" stroke="#b8ab97" stroke-width="1"/>
      <rect x="86" y="30" width="26" height="3.2" rx="0.8" fill="#a69882"/>
      <g fill="#5c361e"><rect x="88" y="33" width="3" height="2.2"/><rect x="94" y="33" width="3" height="2.2"/><rect x="100" y="33" width="3" height="2.2"/><rect x="106" y="33" width="3" height="2.2"/></g>
      <!-- Dual rail bogies -->
      <g fill="#26211c" stroke="#b8ab97" stroke-width="1.2">
        <circle cx="24" cy="42" r="3.6"/><circle cx="35" cy="42" r="3.6"/><circle cx="61" cy="42" r="3.6"/><circle cx="72" cy="42" r="3.6"/>
      </g>`;
  } else if (isCatenaryCar) {
    // Catenary Wiring Car: amber rail motorcar, scissor-lift insulated roof platform, cable reel & overhead wire
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <!-- Overhead catenary contact wire being strung -->
      <path d="M6 9h112" stroke="#e0a12b" stroke-width="1.1" stroke-dasharray="4 2"/>
      <!-- Scissor-lift work platform & pantograph alignment frame -->
      <path d="M48 24l14-9M62 24l-14-9" stroke="#b8ab97" stroke-width="1.3"/>
      <rect x="42" y="12.5" width="26" height="3" rx="1" fill="#f3ede0" stroke="#4a4238" stroke-width="0.8"/>
      <path d="M44 12.5V9.5M66 12.5V9.5" stroke="#d94826" stroke-width="1.2"/>
      <circle cx="55" cy="9" r="1.8" fill="#f6d88b"/>
      <!-- Rear cable reel drum -->
      <circle cx="28" cy="24" r="6" fill="#4a4238" stroke="#e0a12b" stroke-width="1.5"/>
      <circle cx="28" cy="24" r="2.2" fill="#d94826"/>
      <path d="M31 19L45 12" stroke="#b8ab97" stroke-width="0.9"/>
      <!-- Motorcar body & cab -->
      <rect x="18" y="29" width="84" height="11" rx="2" fill="#e0a12b"/>
      <rect x="18" y="35.5" width="84" height="2.6" fill="#26211c"/>
      <path d="M74 20h22c4 0 6 3 6 9H74Z" fill="#e0a12b" stroke="#6e4414" stroke-width="0.8"/>
      <path d="M84 22.5h10l4 4.5H84Z" fill="#181613"/>
      <rect x="76" y="22.5" width="6" height="4.5" rx="0.8" fill="#181613"/>
      <circle cx="100" cy="34" r="1.7" fill="#f6d88b"/>
      <!-- Rail bogies -->
      <g fill="#26211c" stroke="#b8ab97" stroke-width="1.2">
        <circle cx="30" cy="42" r="3.6"/><circle cx="42" cy="42" r="3.6"/><circle cx="78" cy="42" r="3.6"/><circle cx="90" cy="42" r="3.6"/>
      </g>`;
  } else if (isConstruction) {
    const isRoboCon = m.autonomous || /^robo_/.test(id);
    const bodyCol = isRoboCon ? '#06b6d4' : (id === 'track_layer' ? '#2563eb' : '#eab308');
    const trimCol = isRoboCon ? '#0f172a' : '#1e293b';
    const isRailCon = id === 'track_layer' || id === 'tamper';
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <rect x="20" y="30" width="66" height="10" rx="2" fill="${trimCol}"/>
      <rect x="24" y="19" width="32" height="13" rx="2" fill="${bodyCol}" stroke="#f3ede0" stroke-width="0.8"/>
      <rect x="34" y="21.5" width="14" height="6" rx="1" fill="#181613"/>
      <circle cx="38" cy="17" r="2" fill="${isRoboCon ? '#22d3ee' : '#f97316'}"/>
      ${id === 'excavator' || id === 'crane' || id === 'robo_crane'
        ? `<path d="M54 25L86 12L94 26" fill="none" stroke="${bodyCol}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M94 26l6 7-5 2" fill="none" stroke="#b8ab97" stroke-width="1.6"/>`
        : id === 'bulldozer'
        ? `<path d="M86 24h8v15h-8z" fill="#94a3b8" stroke="#181613" stroke-width="0.8"/><path d="M94 24l4 15h-4Z" fill="#e0a12b"/>`
        : `<rect x="56" y="23" width="36" height="9" rx="1.5" fill="${bodyCol}"/><path d="M88 26l14 6" stroke="#b8ab97" stroke-width="2.2" stroke-linecap="round"/>`}
      ${isRailCon
        ? `<g fill="#26211c" stroke="#b8ab97" stroke-width="1.2"><circle cx="30" cy="42" r="3.6"/><circle cx="42" cy="42" r="3.6"/><circle cx="68" cy="42" r="3.6"/><circle cx="80" cy="42" r="3.6"/></g>`
        : `<rect x="22" y="38" width="62" height="5.5" rx="2.7" fill="#181613" stroke="#94a3b8" stroke-width="1"/>`}`;
  } else if (kind === 'metro' || (kind === 'engine' && isMetro)) {
    const lineCol = (m.metroLine && /^#[0-9a-fA-F]{6}$/.test(m.metroLine)) ? m.metroLine : '#dc2626';
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <rect x="6" y="43" width="112" height="2" fill="#e0a12b" opacity="0.65"/>
      <path d="M16 19h84c5 0 8 4 9 11v10H16Z" fill="#1e3a8a"/>
      <rect x="16" y="29" width="93" height="3.2" fill="#f8fafc"/>
      <rect x="16" y="34.5" width="93" height="2.4" fill="${lineCol}"/>
      <g fill="#0f172a"><rect x="22" y="22" width="13" height="5.5" rx="1"/><rect x="39" y="22" width="13" height="5.5" rx="1"/><rect x="56" y="22" width="13" height="5.5" rx="1"/><rect x="73" y="22" width="13" height="5.5" rx="1"/><path d="M92 22h11l4 5.5H92Z"/></g>
      <g fill="#26211c" stroke="#94a3b8" stroke-width="1.2"><circle cx="30" cy="42" r="3.5"/><circle cx="42" cy="42" r="3.5"/><circle cx="84" cy="42" r="3.5"/><circle cx="96" cy="42" r="3.5"/></g>
      <circle cx="106" cy="33" r="1.8" fill="#fef08a"/>`;
  } else if (kind === 'engine') {
    if (isAiMaglev) {
      art = `
        <rect x="6" y="44" width="112" height="4" rx="2" fill="#1e293b"/>
        <rect x="14" y="41" width="96" height="2.4" rx="1.2" fill="#06b6d4" opacity="0.9"/>
        <rect x="26" y="42.5" width="72" height="1.2" rx="0.6" fill="#8b5cf6" opacity="0.85"/>
        <path d="M12 23h64c14 0 26 5.5 34 15.5H12Z" fill="#cbd5e1"/>
        <path d="M12 33h96l2 2.8H12Z" fill="#06b6d4"/>
        <path d="M12 31.4h94l0.8 1.2H12Z" fill="#8b5cf6"/>
        <path d="M72 25h18l11 6.5H72Z" fill="#0f172a"/>
        <g fill="#0f172a"><rect x="20" y="25.5" width="13" height="4.5" rx="1.2"/><rect x="37" y="25.5" width="13" height="4.5" rx="1.2"/><rect x="54" y="25.5" width="13" height="4.5" rx="1.2"/></g>
        <path d="M24 23h20" stroke="#22d3ee" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="106" cy="34.5" r="2.2" fill="#22d3ee"/>`;
    } else if (isMaglev || isMono) {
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
    if (isMaglev || isMono || /^wag_(maglev|mono)_/.test(id)) {
      const glow = isMaglev ? '#06b6d4' : '#e0a12b';
      const trim = isMaglev ? '#8b5cf6' : '#d94826';
      art = `
        <rect x="8" y="44" width="108" height="4" rx="2" fill="#1e293b"/>
        <rect x="18" y="40.5" width="88" height="2.6" rx="1.2" fill="${glow}" opacity="0.9"/>
        <rect x="20" y="21" width="84" height="18" rx="4" fill="#cbd5e1" stroke="#475569" stroke-width="0.8"/>
        <rect x="20" y="32" width="84" height="2.8" fill="${glow}"/>
        <rect x="20" y="30.4" width="84" height="1.2" fill="${trim}"/>
        ${isPass
          ? '<g fill="#0f172a"><rect x="27" y="24" width="12" height="5" rx="1"/><rect x="43" y="24" width="12" height="5" rx="1"/><rect x="59" y="24" width="12" height="5" rx="1"/><rect x="75" y="24" width="12" height="5" rx="1"/></g>'
          : '<rect x="26" y="24" width="72" height="5" rx="1" fill="#475569"/>'}`;
    } else {
      art = `
        <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
        <rect x="22" y="21" width="80" height="19" rx="2.5" fill="${isPass ? '#4d708a' : '#6e6253'}"/>
        ${isPass
          ? '<g fill="#f3ede0"><rect x="28" y="25" width="10" height="6" rx="1"/><rect x="42" y="25" width="10" height="6" rx="1"/><rect x="56" y="25" width="10" height="6" rx="1"/><rect x="70" y="25" width="10" height="6" rx="1"/><rect x="84" y="25" width="10" height="6" rx="1"/></g>'
          : '<path d="M26 21l6-5h60l6 5Z" fill="#3a332b"/><path d="M26 30h72" stroke="#b8ab97" stroke-width="1.2"/>'}
        <g fill="#3a332b" stroke="#b8ab97" stroke-width="1.2">
          <circle cx="36" cy="42" r="3.5"/><circle cx="48" cy="42" r="3.5"/><circle cx="76" cy="42" r="3.5"/><circle cx="88" cy="42" r="3.5"/>
        </g>`;
    }
  } else if (isRoboPod) {
    art = `
      <path d="M6 46h112" stroke="#334155" stroke-width="2.5"/>
      <rect x="24" y="18" width="76" height="22" rx="9" fill="#cbd5e1" stroke="#475569" stroke-width="1"/>
      <rect x="30" y="21.5" width="64" height="9.5" rx="4.5" fill="#0f172a"/>
      <path d="M36 24h52" stroke="#22d3ee" stroke-width="0.9" opacity="0.65"/>
      <rect x="26" y="33.5" width="72" height="2.4" rx="1.2" fill="#06b6d4"/>
      <rect x="38" y="36.2" width="48" height="1.2" rx="0.6" fill="#8b5cf6" opacity="0.85"/>
      <!-- Rooftop cyan LiDAR dome -->
      <rect x="54" y="15.5" width="16" height="2.8" rx="1.2" fill="#334155"/>
      <path d="M57 15.5a5 4.2 0 0 1 10 0Z" fill="#22d3ee"/>
      <circle cx="62" cy="13.8" r="1.4" fill="#ecfeff"/>
      <g fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"><circle cx="38" cy="41.5" r="4"/><circle cx="86" cy="41.5" r="4"/></g>
      <circle cx="96" cy="35" r="1.8" fill="#22d3ee"/>
      <circle cx="28" cy="35" r="1.5" fill="#8b5cf6"/>`;
  } else if (isTrolley && (kind === 'bus' || kind === 'trolley')) {
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <path d="M6 8h112M6 11h112" stroke="#9e907c" stroke-width="0.9" stroke-dasharray="4 2"/>
      <path d="M44 18L26 9M50 18L32 11" stroke="#cbd5e1" stroke-width="1.3" stroke-linecap="round"/>
      <rect x="22" y="18" width="80" height="22" rx="4" fill="#2563eb"/>
      <rect x="22" y="31" width="80" height="3.5" fill="#f3ede0" opacity="0.9"/>
      <g fill="#181613"><rect x="28" y="22" width="12" height="7" rx="1.2"/><rect x="44" y="22" width="12" height="7" rx="1.2"/><rect x="60" y="22" width="12" height="7" rx="1.2"/><rect x="76" y="22" width="18" height="7" rx="1.2"/></g>
      <g fill="#26211c" stroke="#d9d0be" stroke-width="1.5"><circle cx="38" cy="41" r="4.5"/><circle cx="84" cy="41" r="4.5"/></g>
      <circle cx="100" cy="36" r="1.6" fill="#f6d88b"/>`;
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
    const isCargoDrone = id === 'air_cargo_drone' || m.shape === 'drone' || /drone/i.test(name);
    art = isEvtol
      ? `<!-- Quad shrouded eVTOL / Cargo Drone -->
         <path d="M18 22h88" stroke="#64748b" stroke-width="2.4" stroke-linecap="round"/>
         <!-- Left & right shrouded rotor ducts -->
         <rect x="14" y="17" width="20" height="5.5" rx="2.5" fill="#1e293b" stroke="#06b6d4" stroke-width="1.3"/>
         <rect x="36" y="18" width="16" height="4.5" rx="2" fill="#1e293b" stroke="#22d3ee" stroke-width="1.1"/>
         <rect x="72" y="18" width="16" height="4.5" rx="2" fill="#1e293b" stroke="#22d3ee" stroke-width="1.1"/>
         <rect x="90" y="17" width="20" height="5.5" rx="2.5" fill="#1e293b" stroke="#06b6d4" stroke-width="1.3"/>
         <path d="M17 19.6h14M38 20.2h12M74 20.2h12M93 19.6h14" stroke="#67e8f9" stroke-width="1.2" opacity="0.8"/>
         <!-- Underslung titanium pod -->
         ${isCargoDrone
           ? '<rect x="38" y="25" width="48" height="15" rx="3" fill="#cbd5e1" stroke="#475569" stroke-width="1"/><rect x="42" y="29" width="40" height="3.2" rx="1" fill="#06b6d4"/><rect x="44" y="34" width="36" height="2.4" rx="1" fill="#8b5cf6" opacity="0.8"/><circle cx="84" cy="31" r="1.8" fill="#22d3ee"/>'
           : '<path d="M34 32c4-6 14-8 28-8s24 2 28 8c-2 6-12 8-28 8s-26-2-28-8Z" fill="#cbd5e1" stroke="#475569" stroke-width="1"/><path d="M56 26.5h20c5 0 9 2.2 10 5H56Z" fill="#0f172a"/><path d="M38 34h48" stroke="#06b6d4" stroke-width="2" stroke-linecap="round"/><circle cx="88" cy="32" r="1.8" fill="#22d3ee"/>'}
         <path d="M44 42h36M50 39v3M74 39v3" stroke="#64748b" stroke-width="1.5"/>`
      : isHeli
      ? `<path d="M24 14h74M61 14v7" stroke="#d9d0be" stroke-width="2" stroke-linecap="round"/>
         <ellipse cx="62" cy="28" rx="22" ry="9" fill="#d94826"/>
         <path d="M62 21c10 0 18 3 19 7H62Z" fill="#181613"/>
         <path d="M40 28H20l-4-6" fill="none" stroke="#a69882" stroke-width="3" stroke-linecap="round"/>
         <path d="M46 40h32M52 36v4M72 36v4" stroke="#a69882" stroke-width="1.8"/>`
      : `<path d="M16 32h72c10 0 18-3 20-6-4-4-10-6-20-6H34l-14-9h-6l5 12Z" fill="#f3ede0"/>
         <path d="M48 28l-14 11h12l16-11Z" fill="#a69882"/>
         <path d="M26 28h72" stroke="#d94826" stroke-width="2"/>
         <path d="M90 23h8l4 3h-12Z" fill="#181613"/>`;
  } else if (isRoboHauler) {
    art = `
      <path d="M6 46h112" stroke="#334155" stroke-width="2.5"/>
      <!-- Cabless autonomous drone freight body -->
      <path d="M16 18h76c8 0 13 4 14 11v11H16Z" fill="#cbd5e1" stroke="#475569" stroke-width="1"/>
      <rect x="20" y="22" width="66" height="12" rx="2" fill="#1e293b"/>
      <rect x="22" y="27" width="62" height="2.8" rx="1" fill="#06b6d4"/>
      <rect x="22" y="31" width="44" height="1.5" rx="0.7" fill="#8b5cf6" opacity="0.85"/>
      <!-- Cyan nose lightbar + roof LiDAR bar -->
      <rect x="92" y="26" width="13" height="3.2" rx="1.5" fill="#22d3ee"/>
      <rect x="86" y="15.5" width="12" height="2.8" rx="1.2" fill="#06b6d4"/>
      <g fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"><circle cx="30" cy="41.5" r="4.2"/><circle cx="58" cy="41.5" r="4.2"/><circle cx="90" cy="41.5" r="4.2"/></g>`;
  } else if (isSemi) {
    art = `
      <path d="M6 46h112" stroke="#5c5246" stroke-width="2.5"/>
      <!-- Corrugated intermodal container semi-trailer -->
      <rect x="12" y="16" width="66" height="22" rx="1.5" fill="#1d4ed8" stroke="#93c5fd" stroke-width="0.8"/>
      <g stroke="#1e3a8a" stroke-width="1.1"><path d="M22 17v20M32 17v20M42 17v20M52 17v20M62 17v20M72 17v20"/></g>
      <rect x="14" y="37" width="64" height="3" fill="#334155"/>
      <!-- Fifth-wheel hitch & tractor unit -->
      <rect x="74" y="35" width="10" height="3" fill="#1e293b"/>
      <path d="M80 20h18l8 8v12H80Z" fill="#d94826"/>
      <path d="M86 23h10l5 5H86Z" fill="#181613"/>
      <g fill="#26211c" stroke="#d9d0be" stroke-width="1.5"><circle cx="24" cy="41.5" r="4"/><circle cx="35" cy="41.5" r="4"/><circle cx="84" cy="41.5" r="4.2"/><circle cx="99" cy="41.5" r="4.2"/></g>
      <circle cx="104" cy="36" r="1.6" fill="#f6d88b"/>`;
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
    case 'first_income':
    case 'earn_income':
      inner = '<circle cx="13" cy="13" r="6" fill="#e0a12b"/><text x="13" y="16" text-anchor="middle" font-size="8" font-weight="700" fill="#181613">$</text><path d="M22 17l4-8 4 4" stroke="#2e9b63" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
      break;
    case 'build_civic':
      inner = '<rect x="7" y="8" width="12" height="12" rx="1.5" fill="#e0a12b"/><path d="M13 11v6M10 14h6" stroke="#181613" stroke-width="1.6"/><circle cx="26" cy="14" r="5" fill="#2e9b63"/><path d="M26 19v2" stroke="#7d4a21" stroke-width="2"/>';
      break;
    case 'rep_customs':
    case 'rep_connect_customs':
      inner = '<path d="M4 18h28" stroke="#6e6253" stroke-width="2.6"/><path d="M4 18h28" stroke="#f3ede0" stroke-width="0.9" stroke-dasharray="3 2"/><rect x="6" y="7" width="8" height="10" rx="1" fill="#4a4238" stroke="#e0a12b" stroke-width="1"/><path d="M14 11l14-4" stroke="#d94826" stroke-width="2" stroke-linecap="round"/><path d="M16 10.4l4-1.1M22 8.7l4-1.1" stroke="#f3ede0" stroke-width="1.4" stroke-linecap="round"/><rect x="27" y="10" width="2.5" height="7" fill="#a69882"/>';
      break;
    case 'rep_utilities':
    case 'rep_starter_utilities':
      inner = '<rect x="5" y="7" width="12" height="13" rx="1.2" fill="#4a4238" stroke="#cbbda6" stroke-width="0.9"/><rect x="7.5" y="10" width="2.5" height="2.5" fill="#f2c66d"/><rect x="12" y="10" width="2.5" height="2.5" fill="#f2c66d"/><rect x="7.5" y="14.5" width="2.5" height="2.5" fill="#f2c66d"/><polygon points="24,5 21,10.5 23.8,10.5 22.5,14.5 27,9 24.2,9" fill="#e0a12b"/><path d="M29.5 6.5c-1.8 2.4-2.5 3.8-2.5 5a2.5 2.5 0 0 0 5 0c0-1.2-.7-2.6-2.5-5Z" fill="#5a86a8"/><circle cx="24" cy="18" r="2.6" fill="#d94826"/><circle cx="24" cy="18" r="1.1" fill="#f2c66d"/>';
      break;
    case 'rep_deposits_trade':
      inner = '<polygon points="6,18 9,10 14,8 18,12 17,18" fill="#5a86a8" stroke="#93c5fd" stroke-width="0.8"/><circle cx="11" cy="14" r="1.4" fill="#e0a12b"/><path d="M19 13h5M22 10.5l2.5 2.5-2.5 2.5" stroke="#f3ede0" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="29" cy="13" r="4.5" fill="#e0a12b"/><text x="29" y="15.5" text-anchor="middle" font-size="6.5" font-weight="700" fill="#181613">$</text>';
      break;
    case 'nat_deposits':
      inner = '<circle cx="17" cy="12" r="7.5" fill="none" stroke="#5a86a8" stroke-width="1.3" stroke-dasharray="2.5 1.5"/><polygon points="17,7.5 21.5,12 17,16.5 12.5,12" fill="#e0a12b" stroke="#f3ede0" stroke-width="0.8"/><path d="M22.5 17.5l4 3" stroke="#cbbda6" stroke-width="1.8" stroke-linecap="round"/>';
      break;
    case 'nat_research':
      inner = '<circle cx="18" cy="14" r="6.5" fill="none" stroke="#a69882" stroke-width="1.4" stroke-dasharray="3 2"/><circle cx="18" cy="14" r="2.6" fill="#e0a12b"/><path d="M18 5v3M12 7.5l2 2M24 7.5l-2 2" stroke="#f2c66d" stroke-width="1.3" stroke-linecap="round"/>';
      break;
    default:
      inner = '<rect x="5" y="5" width="26" height="14" rx="3" fill="#26211c" stroke="#e0a12b" stroke-width="1.2"/><text x="18" y="15" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0">⌘K</text>';
      break;
  }
  return `<svg class="qs-thumb-svg" viewBox="0 0 36 24" width="36" height="24" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="36" height="24" rx="5" fill="#181613" fill-opacity="0.82"/>${inner}</svg>`;
}

/**
 * Clean, annotated horizontal SVG schematic (340x86) for Help & Getting Started windows.
 * Styled in the warm "Railhead Dispatch" palette, crisp at any DPR.
 * Supported kinds: `'first_route'`, `'city_loop'`, `'republic_day1'`, `'nation_day1'`.
 * @param {string} kind
 * @returns {string} inline SVG markup
 */
export function helpDiagramSvg(kind) {
  const k = String(kind || 'first_route');
  const font = 'font-family="system-ui,-apple-system,sans-serif"';
  let inner = '';

  switch (k) {
    case 'city_loop':
      inner = `
        <!-- Stage 1: Transport + Civic -->
        <rect x="8" y="14" width="84" height="44" rx="5" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <rect x="16" y="21" width="16" height="9" rx="2" fill="#d94826"/>
        <circle cx="20" cy="31" r="1.6" fill="#f3ede0"/><circle cx="28" cy="31" r="1.6" fill="#f3ede0"/>
        <rect x="38" y="20" width="12" height="11" rx="1.5" fill="#e0a12b"/>
        <path d="M44 22.5v6M41 25.5h6" stroke="#181613" stroke-width="1.5"/>
        <circle cx="62" cy="25" r="5" fill="#2e9b63"/>
        <path d="M62 30v2.5" stroke="#8c4a1c" stroke-width="1.8"/>
        <text x="50" y="43" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0" ${font}>Transport + Civic</text>
        <text x="50" y="53" text-anchor="middle" font-size="6.4" fill="#cbbda6" ${font}>Clinic · School · Park</text>

        <!-- Arrow 1 -->
        <path d="M94 36h13M104 32.5l4 3.5-4 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 2: Happiness Up -->
        <rect x="110" y="14" width="66" height="44" rx="5" fill="#26211c" stroke="#2e9b63" stroke-width="1"/>
        <circle cx="137" cy="27" r="6.5" fill="#e0a12b"/>
        <circle cx="135" cy="25.5" r="1" fill="#181613"/><circle cx="139" cy="25.5" r="1" fill="#181613"/>
        <path d="M134 28.8q3 2.6 6 0" fill="none" stroke="#181613" stroke-width="1.2" stroke-linecap="round"/>
        <path d="M150 32v-9M147 26l3-3 3 3" fill="none" stroke="#4ade80" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="143" y="45" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0" ${font}>Happiness ↑</text>
        <text x="143" y="54" text-anchor="middle" font-size="6.2" fill="#8fd1a8" ${font}>Low tax &amp; smog</text>

        <!-- Arrow 2 -->
        <path d="M178 36h13M188 32.5l4 3.5-4 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 3: R/C/I Demand Up -->
        <rect x="194" y="14" width="66" height="44" rx="5" fill="#26211c" stroke="#5a86a8" stroke-width="1"/>
        <rect x="208" y="25" width="7" height="9" rx="1" fill="#2e9b63"/>
        <rect x="219" y="21" width="7" height="13" rx="1" fill="#5a86a8"/>
        <rect x="230" y="18" width="7" height="16" rx="1" fill="#e0a12b"/>
        <path d="M244 33v-10M241 26l3-3 3 3" fill="none" stroke="#4ade80" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="227" y="45" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0" ${font}>R/C/I Demand ↑</text>
        <text x="227" y="54" text-anchor="middle" font-size="6.2" fill="#cbbda6" ${font}>Zones develop</text>

        <!-- Arrow 3 -->
        <path d="M262 36h13M272 32.5l4 3.5-4 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 4: Town Growth -->
        <rect x="278" y="14" width="54" height="44" rx="5" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <rect x="288" y="24" width="8" height="11" rx="1" fill="#a69882"/>
        <rect x="298" y="19" width="10" height="16" rx="1" fill="#f3ede0"/>
        <rect x="310" y="22" width="9" height="13" rx="1" fill="#cbbda6"/>
        <rect x="301" y="22" width="2" height="2" fill="#181613"/><rect x="305" y="22" width="2" height="2" fill="#181613"/>
        <text x="305" y="45" text-anchor="middle" font-size="7.5" font-weight="700" fill="#f3ede0" ${font}>Town Growth</text>
        <text x="305" y="54" text-anchor="middle" font-size="6.2" fill="#f2c66d" ${font}>More riders</text>

        <!-- Feedback arc -->
        <path d="M305 60v8c0 4-4 6-10 6H60c-6 0-10-2-10-6v-6M47 64l3-4 3 4" fill="none" stroke="#6e6253" stroke-width="1.2" stroke-dasharray="3 2" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="176" y="72" text-anchor="middle" font-size="6.5" fill="#a69882" ${font}>Growing towns generate more passengers &amp; tax revenue</text>`;
      break;

    case 'republic_day1':
      inner = `
        <!-- Stage 1: Border Customs -->
        <rect x="8" y="14" width="94" height="54" rx="5" fill="#26211c" stroke="#d94826" stroke-width="1"/>
        <path d="M18 42h74" stroke="#6e6253" stroke-width="3.2"/>
        <path d="M18 42h74" stroke="#f3ede0" stroke-width="0.9" stroke-dasharray="4 3"/>
        <rect x="24" y="24" width="16" height="16" rx="1.5" fill="#4a4238" stroke="#e0a12b" stroke-width="0.9"/>
        <path d="M40 31l26-6" stroke="#d94826" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M44 30l6-1.4M54 27.6l6-1.4" stroke="#f3ede0" stroke-width="1.5" stroke-linecap="round"/>
        <rect x="66" y="28" width="3" height="12" fill="#a69882"/>
        <text x="55" y="55" text-anchor="middle" font-size="7.6" font-weight="700" fill="#f3ede0" ${font}>Border Customs</text>
        <text x="55" y="64" text-anchor="middle" font-size="6.2" fill="#cbbda6" ${font}>Starter Roads · Imports</text>

        <!-- Arrow 1 -->
        <path d="M105 41h16M117 37l4.5 4-4.5 4" fill="none" stroke="#e0a12b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 2: Construction Office -->
        <rect x="124" y="14" width="92" height="54" rx="5" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <rect x="136" y="26" width="30" height="16" rx="1.5" fill="#475569" stroke="#a69882" stroke-width="0.9"/>
        <path d="M134 26l17-6 17 6Z" fill="#3a332b" stroke="#e0a12b" stroke-width="0.9"/>
        <rect x="142" y="32" width="8" height="10" fill="#181613"/>
        <rect x="154" y="32" width="8" height="10" fill="#181613"/>
        <path d="M174 42V22h18v20M172 25h22" fill="none" stroke="#e0a12b" stroke-width="1.8"/>
        <path d="M183 25v8" stroke="#f3ede0" stroke-width="1"/>
        <text x="170" y="55" text-anchor="middle" font-size="7.6" font-weight="700" fill="#f3ede0" ${font}>Construction Office</text>
        <text x="170" y="64" text-anchor="middle" font-size="6.2" fill="#f2c66d" ${font}>Auto-built · Brigades</text>

        <!-- Arrow 2 -->
        <path d="M219 41h16M231 37l4.5 4-4.5 4" fill="none" stroke="#e0a12b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 3: Housing + Power/Water/Heat -->
        <rect x="238" y="14" width="94" height="54" rx="5" fill="#26211c" stroke="#5a86a8" stroke-width="1"/>
        <rect x="247" y="21" width="18" height="22" rx="1.5" fill="#4a4238" stroke="#cbbda6" stroke-width="0.9"/>
        <g fill="#f2c66d"><rect x="250" y="24" width="3" height="3"/><rect x="256" y="24" width="3" height="3"/><rect x="250" y="30" width="3" height="3"/><rect x="256" y="30" width="3" height="3"/></g>
        <!-- Power, Water, Heat pills -->
        <polygon points="278,20 274.5,26.5 277.5,26.5 276,31 281.5,24.5 278.5,24.5" fill="#e0a12b"/>
        <path d="M294 20.5c-2.2 3-3.2 4.8-3.2 6.4a3.2 3.2 0 0 0 6.4 0c0-1.6-1-3.4-3.2-6.4Z" fill="#5a86a8"/>
        <circle cx="312" cy="26" r="4.5" fill="#d94826"/>
        <circle cx="312" cy="26" r="2" fill="#f2c66d"/>
        <text x="295" y="40" text-anchor="middle" font-size="6.2" fill="#cbbda6" ${font}>Power · Water · Heat</text>
        <text x="285" y="55" text-anchor="middle" font-size="7.4" font-weight="700" fill="#f3ede0" ${font}>Housing + Utilities</text>
        <text x="285" y="64" text-anchor="middle" font-size="6.2" fill="#8fd1a8" ${font}>Ready before frost</text>

        <text x="170" y="80" text-anchor="middle" font-size="6.4" fill="#a69882" ${font}>Republic Day-1 Survival Sequence · Watch Utility Lenses (Alt+1..6)</text>`;
      break;

    case 'nation_day1':
      inner = `
        <!-- Stage 1: Geological Deposits -->
        <rect x="8" y="14" width="76" height="52" rx="5" fill="#26211c" stroke="#5a86a8" stroke-width="1"/>
        <circle cx="46" cy="31" r="10" fill="#5a86a8" fill-opacity="0.18" stroke="#60a5fa" stroke-width="1.2" stroke-dasharray="3 2"/>
        <polygon points="46,24 52,31 46,38 40,31" fill="#e0a12b" stroke="#f3ede0" stroke-width="0.8"/>
        <text x="46" y="53" text-anchor="middle" font-size="7.2" font-weight="700" fill="#f3ede0" ${font}>Deposits</text>
        <text x="46" y="62" text-anchor="middle" font-size="6.1" fill="#93c5fd" ${font}>Alt+5 Lens</text>

        <!-- Arrow 1 -->
        <path d="M86 40h11M94 36.5l3.5 3.5-3.5 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 2: Extractors + Shelter -->
        <rect x="99" y="14" width="84" height="52" rx="5" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <polygon points="113,38 122,23 131,38" fill="#8c4a1c" stroke="#cbbda6" stroke-width="0.9"/>
        <rect x="142" y="27" width="18" height="11" rx="1.5" fill="#a67c52" stroke="#f3ede0" stroke-width="0.8"/>
        <path d="M140 27l11-6 11 6Z" fill="#6e3b26"/>
        <rect x="149" y="32" width="4" height="6" fill="#181613"/>
        <text x="141" y="53" text-anchor="middle" font-size="7.2" font-weight="700" fill="#f3ede0" ${font}>Extractors + Shelter</text>
        <text x="141" y="62" text-anchor="middle" font-size="6.1" fill="#cbbda6" ${font}>Timber · Stone · Huts</text>

        <!-- Arrow 2 -->
        <path d="M185 40h11M193 36.5l3.5 3.5-3.5 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 3: Elder Circle -->
        <rect x="198" y="14" width="66" height="52" rx="5" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <circle cx="231" cy="31" r="9" fill="none" stroke="#a69882" stroke-width="1.5" stroke-dasharray="3.5 2"/>
        <circle cx="231" cy="31" r="3.5" fill="#e0a12b"/>
        <path d="M231 19v3M223 22l2 2M239 22l-2 2" stroke="#f2c66d" stroke-width="1.2" stroke-linecap="round"/>
        <text x="231" y="53" text-anchor="middle" font-size="7.2" font-weight="700" fill="#f3ede0" ${font}>Elder Circle</text>
        <text x="231" y="62" text-anchor="middle" font-size="6.1" fill="#f2c66d" ${font}>Research Pts</text>

        <!-- Arrow 3 -->
        <path d="M266 40h11M274 36.5l3.5 3.5-3.5 3.5" fill="none" stroke="#e0a12b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Stage 4: Era Up -->
        <rect x="279" y="14" width="53" height="52" rx="5" fill="#26211c" stroke="#2e9b63" stroke-width="1"/>
        <path d="M294 37l11-12 11 12" fill="none" stroke="#4ade80" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M298 39l7-8 7 8" fill="none" stroke="#e0a12b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="305" y="53" text-anchor="middle" font-size="7.4" font-weight="700" fill="#f3ede0" ${font}>Era Up</text>
        <text x="305" y="62" text-anchor="middle" font-size="6.1" fill="#8fd1a8" ${font}>New Tech</text>

        <text x="170" y="79" text-anchor="middle" font-size="6.4" fill="#a69882" ${font}>Stone Age → Bronze Age → Modern Era via Nation Command Hub</text>`;
      break;

    case 'first_route':
    default:
      inner = `
        <!-- Coal Mine -->
        <rect x="8" y="24" width="50" height="36" rx="4" fill="#26211c" stroke="#a69882" stroke-width="1"/>
        <polygon points="18,45 24,33 32,30 42,35 46,45" fill="#3a3530" stroke="#8c7f6e" stroke-width="0.9"/>
        <path d="M31 30v-3h4v3" stroke="#e0a12b" stroke-width="1.2" fill="none"/>
        <text x="33" y="55" text-anchor="middle" font-size="7" font-weight="700" fill="#f3ede0" ${font}>Coal Mine</text>

        <!-- Blue catchment halo overlapping mine edge & Station A -->
        <rect x="64" y="18" width="58" height="48" rx="6" fill="#3b82f6" fill-opacity="0.16" stroke="#60a5fa" stroke-width="1.1" stroke-dasharray="3 2"/>
        <path d="M58 42h14" stroke="#60a5fa" stroke-width="1.3" stroke-dasharray="2 2"/>
        <text x="93" y="76" text-anchor="middle" font-size="6.2" fill="#93c5fd" ${font}>blue catchment</text>

        <!-- Station A -->
        <rect x="72" y="28" width="42" height="28" rx="3.5" fill="#2c2620" stroke="#e0a12b" stroke-width="1.1"/>
        <path d="M77 41h32M80 41v-6l13-4 13 4v6" fill="none" stroke="#f3ede0" stroke-width="1.2"/>
        <text x="93" y="52" text-anchor="middle" font-size="7" font-weight="700" fill="#f3ede0" ${font}>Station A</text>

        <!-- Rail double line between Station A and Station B -->
        <path d="M114 40h98M114 44h98" stroke="#a69882" stroke-width="1.3"/>
        <path d="M118 42h90" stroke="#6e6253" stroke-width="4" stroke-dasharray="2 4"/>

        <!-- Depot above rail with exit arrow -->
        <rect x="136" y="7" width="54" height="21" rx="3.5" fill="#2c2620" stroke="#e0a12b" stroke-width="1.1"/>
        <text x="163" y="19.5" text-anchor="middle" font-size="6.8" font-weight="700" fill="#f2c66d" ${font}>Depot exit →</text>
        <path d="M163 28v11M160 35.5l3 3.5 3-3.5" fill="none" stroke="#e0a12b" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="163" y="57" text-anchor="middle" font-size="6.2" fill="#cbbda6" ${font}>Rail line + Orders</text>

        <!-- Station B -->
        <rect x="212" y="28" width="42" height="28" rx="3.5" fill="#2c2620" stroke="#e0a12b" stroke-width="1.1"/>
        <path d="M217 41h32M220 41v-6l13-4 13 4v6" fill="none" stroke="#f3ede0" stroke-width="1.2"/>
        <text x="233" y="52" text-anchor="middle" font-size="7" font-weight="700" fill="#f3ede0" ${font}>Station B</text>

        <!-- Connector to Power Plant -->
        <path d="M254 42h10" stroke="#a69882" stroke-width="1.3" stroke-dasharray="2 2"/>

        <!-- Power Plant -->
        <rect x="264" y="24" width="46" height="36" rx="4" fill="#26211c" stroke="#d94826" stroke-width="1"/>
        <rect x="272" y="29" width="5" height="14" fill="#5c5246"/>
        <rect x="280" y="31" width="5" height="12" fill="#5c5246"/>
        <polygon points="295,29 291.5,35.5 294.5,35.5 293,41 298.5,34 295.5,34" fill="#e0a12b"/>
        <text x="287" y="55" text-anchor="middle" font-size="6.8" font-weight="700" fill="#f3ede0" ${font}>Power Plant</text>

        <!-- Payout $ -->
        <path d="M311 42h7M315 39l3 3-3 3" fill="none" stroke="#2e9b63" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="326" cy="42" r="8" fill="#e0a12b"/>
        <text x="326" y="45" text-anchor="middle" font-size="10" font-weight="700" fill="#181613" ${font}>$</text>`;
      break;
  }

  return `<svg class="ui-help-diagram-svg" data-diagram="${esc(k)}" viewBox="0 0 340 86" width="340" height="86" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <rect width="340" height="86" rx="8" fill="#181613" fill-opacity="0.88" stroke="#4a4238" stroke-width="1"/>
  ${inner}
</svg>`;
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
 * Pure-code SVG building illustration (96x56) in the warm "Railhead Dispatch" palette.
 * Covers Republic/utility & rail construction buildings (`heat_exchanger`, `rail_construction_office`,
 * `heating_plant`, `power_substation`, `water_tower`, `water_pumping_station`) with a clean fallback.
 * @param {string} buildingId
 * @returns {string} inline SVG markup
 */
export function buildingIllustrationSvg(buildingId) {
  const id = String(buildingId || '');
  let art = '';
  switch (id) {
    case 'heat_exchanger':
      art = `
        <path d="M8 48h80" stroke="#4a4238" stroke-width="2"/>
        <!-- Brick & enamel pump house -->
        <rect x="14" y="24" width="34" height="23" rx="2" fill="#6e3b26" stroke="#a69882" stroke-width="0.9"/>
        <path d="M12 24l19-8 19 8Z" fill="#3a332b"/>
        <rect x="20" y="30" width="8" height="7" rx="1" fill="#f2c66d"/>
        <rect x="33" y="30" width="9" height="17" rx="1" fill="#26211c"/>
        <!-- Twin insulated cylindrical heat-exchange drums -->
        <rect x="52" y="20" width="30" height="9" rx="4.5" fill="#d94826" stroke="#f3ede0" stroke-width="0.9"/>
        <rect x="52" y="33" width="30" height="9" rx="4.5" fill="#5a86a8" stroke="#f3ede0" stroke-width="0.9"/>
        <!-- Connecting hot/cold manifold pipes & pressure gauge -->
        <path d="M48 24.5h4M48 37.5h4M67 29v4M76 29v4" stroke="#e0a12b" stroke-width="2"/>
        <circle cx="67" cy="14" r="4" fill="#f3ede0" stroke="#e0a12b" stroke-width="1.2"/>
        <path d="M67 14l2-2" stroke="#d94826" stroke-width="1.2" stroke-linecap="round"/>`;
      break;
    case 'rail_construction_office':
      art = `
        <path d="M6 48h84" stroke="#5c5246" stroke-width="2.5"/>
        <!-- Rail spur & stacked sleepers -->
        <path d="M6 46h84" stroke="#a69882" stroke-width="1" stroke-dasharray="4 3"/>
        <!-- Twin-bay rail workshop shed -->
        <rect x="12" y="20" width="48" height="26" rx="1.5" fill="#475569" stroke="#a69882" stroke-width="0.9"/>
        <path d="M10 20l26-9 26 9Z" fill="#26211c" stroke="#e0a12b" stroke-width="1"/>
        <rect x="17" y="28" width="15" height="18" rx="1" fill="#181613"/>
        <rect x="38" y="28" width="16" height="18" rx="1" fill="#181613"/>
        <path d="M17 31h15M38 31h16" stroke="#e0a12b" stroke-width="1.5"/>
        <!-- Overhead yard gantry crane & rail stack -->
        <path d="M64 46V16h22v30" fill="none" stroke="#e0a12b" stroke-width="2"/>
        <path d="M62 19h26" stroke="#d94826" stroke-width="2.2"/>
        <path d="M75 19v12" stroke="#f3ede0" stroke-width="1.1"/>
        <rect x="68" y="39" width="14" height="3" rx="0.8" fill="#8c4a1c"/>
        <rect x="70" y="35.5" width="10" height="3" rx="0.8" fill="#a69882"/>`;
      break;
    case 'heating_plant':
      art = `
        <path d="M8 48h80" stroke="#4a4238" stroke-width="2"/>
        <!-- Twin tall smokestacks & warm steam plumes -->
        <rect x="20" y="10" width="7" height="37" rx="1" fill="#4a4238"/>
        <rect x="20" y="14" width="7" height="3" fill="#d94826"/>
        <rect x="32" y="13" width="7" height="34" rx="1" fill="#5c5246"/>
        <rect x="32" y="17" width="7" height="3" fill="#d94826"/>
        <circle cx="27" cy="7" r="3.5" fill="#f3ede0" opacity="0.5"/>
        <circle cx="38" cy="9" r="3" fill="#f3ede0" opacity="0.4"/>
        <!-- Boiler hall with glowing furnace vents -->
        <rect x="16" y="25" width="54" height="22" rx="2" fill="#3a332b" stroke="#a69882" stroke-width="0.9"/>
        <rect x="24" y="31" width="10" height="9" rx="1" fill="#d94826"/>
        <rect x="38" y="31" width="10" height="9" rx="1" fill="#e0a12b"/>
        <rect x="52" y="31" width="10" height="9" rx="1" fill="#d94826"/>
        <!-- Insulated steam header pipe -->
        <path d="M70 32h14v15" fill="none" stroke="#e0a12b" stroke-width="3" stroke-linecap="round"/>`;
      break;
    case 'substation':
    case 'power_substation':
      art = `
        <path d="M8 48h80" stroke="#4a4238" stroke-width="2"/>
        <!-- Steel lattice portal gantry -->
        <path d="M16 47V14h64v33M16 20h64" fill="none" stroke="#94a3b8" stroke-width="1.8"/>
        <!-- Twin transformers with ceramic insulator bushings -->
        <rect x="24" y="28" width="20" height="19" rx="1.5" fill="#475569" stroke="#cbd5e1" stroke-width="0.9"/>
        <rect x="52" y="28" width="20" height="19" rx="1.5" fill="#475569" stroke="#cbd5e1" stroke-width="0.9"/>
        <path d="M29 28v-8M39 28v-8M57 28v-8M67 28v-8" stroke="#f3ede0" stroke-width="2.2" stroke-dasharray="2 1"/>
        <!-- Copper busbars & lightning bolt emblem -->
        <path d="M29 20h38" stroke="#e0a12b" stroke-width="1.4"/>
        <polygon points="49,8 44,17 48,17 46,24 53,14 49,14" fill="#facc15"/>`;
      break;
    case 'water_tower':
      art = `
        <path d="M12 48h72" stroke="#4a4238" stroke-width="2"/>
        <!-- Cross-braced steel stilts & central riser standpipe -->
        <path d="M34 47l6-21M62 47l-6-21M36 41h24M38 34h20M38 44l18-10M58 44l-18-10" stroke="#786b5c" stroke-width="1.6"/>
        <rect x="46" y="26" width="4" height="21" fill="#5a86a8"/>
        <!-- Elevated cylindrical tank & conical cap -->
        <rect x="30" y="13" width="36" height="14" rx="2.5" fill="#dfd6c3" stroke="#4a4238" stroke-width="1"/>
        <rect x="30" y="18" width="36" height="4" fill="#5a86a8"/>
        <path d="M28 13l20-7 20 7Z" fill="#d94826"/>
        <circle cx="48" cy="5.5" r="1.4" fill="#e0a12b"/>`;
      break;
    case 'water_pump':
    case 'water_pumping_station':
      art = `
        <!-- Riverside intake water basin -->
        <rect x="8" y="40" width="80" height="10" rx="2" fill="#263138"/>
        <path d="M12 45c8 2 14-2 22 0s14-2 22 0 14-2 22 0" fill="none" stroke="#5a86a8" stroke-width="1.6"/>
        <!-- Brick pumphouse with arched windows -->
        <rect x="18" y="19" width="44" height="23" rx="2" fill="#8c4a2b" stroke="#dfd6c3" stroke-width="0.9"/>
        <path d="M16 19l24-8 24 8Z" fill="#3a332b"/>
        <path d="M24 35v-7a4 4 0 0 1 8 0v7ZM36 35v-7a4 4 0 0 1 8 0v7ZM48 35v-7a4 4 0 0 1 8 0v7Z" fill="#f2c66d"/>
        <!-- Discharge pipe manifold & valve wheel -->
        <path d="M62 27h16v14" fill="none" stroke="#5a86a8" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="72" cy="27" r="3.5" fill="none" stroke="#d94826" stroke-width="1.5"/>`;
      break;
    default:
      art = `
        <path d="M10 48h76" stroke="#4a4238" stroke-width="2"/>
        <rect x="24" y="18" width="48" height="29" rx="2" fill="#4a4238" stroke="#e0a12b" stroke-width="1"/>
        <path d="M22 18l26-8 26 8Z" fill="#26211c"/>
        <g fill="#f2c66d"><rect x="30" y="24" width="8" height="6" rx="1"/><rect x="44" y="24" width="8" height="6" rx="1"/><rect x="58" y="24" width="8" height="6" rx="1"/></g>`;
      break;
  }
  return `<svg class="ui-bldg-svg" data-building="${esc(id)}" viewBox="0 0 96 56" width="96" height="56" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <rect width="96" height="56" rx="8" fill="#181613" fill-opacity="0.82"/>
  ${art}
</svg>`;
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
