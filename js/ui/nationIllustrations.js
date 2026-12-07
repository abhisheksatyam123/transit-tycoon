/**
 * Pure-code SVG illustrations for Phase 4 of the Stone-Age-to-Modern-Age Nation Builder.
 * Styled in the "Railhead Dispatch" architectural drafting & railway enamel palette.
 *
 * Constraints:
 *  - 100% pure-code inline SVG strings (ZERO raster images, ZERO external URLs, ZERO Math.random).
 *  - Deterministic, crisp vector geometry at any DPR.
 *
 * Exports:
 *  - getEraBannerSvg(eraId, opts)
 *  - getNationBuildingSvg(buildingId, category)
 *  - getDepositIconSvg(depositId)
 *  - getEraProgressionStripSvg(currentEraId, unlockedEraIds)
 */

const PALETTE = {
  charcoal: '#1c1a17',
  elevated: '#23201c',
  deep: '#141311',
  cream: '#f3ede0',
  muted: '#a69d8f',
  brass: '#e0a12b',
  brassDark: '#b87a1c',
  brassLight: '#f2c66d',
  vermilion: '#d94826',
  vermilionDark: '#9e2f16',
  signalGreen: '#2e9b63',
  signalGreenDark: '#1f6e45',
  stoneLight: '#8c8376',
  stoneMid: '#5c5246',
  stoneDark: '#3a332b',
  ochre: '#c78a3b',
  terracotta: '#b85322',
  timber: '#8c4a1c',
  timberLight: '#b56527',
  slateBlue: '#4d708a',
  mineralOlive: '#7a8a46',
};

const ERA_ORDER = [
  { id: 'stone', label: 'STONE', numeral: 'I' },
  { id: 'bronze_iron', label: 'BRONZE', numeral: 'II' },
  { id: 'medieval_steam', label: 'STEAM', numeral: 'III' },
  { id: 'industrial', label: 'INDUST', numeral: 'IV' },
  { id: 'electrical_oil', label: 'ELECTR', numeral: 'V' },
  { id: 'modern', label: 'MODERN', numeral: 'VI' },
];

const ERA_ALIASES = {
  stone: 'stone',
  stone_age: 'stone',
  bronze_iron: 'bronze_iron',
  bronze: 'bronze_iron',
  medieval_steam: 'medieval_steam',
  coal_steam: 'medieval_steam',
  steam: 'medieval_steam',
  industrial: 'industrial',
  modern_industrial: 'industrial',
  electrical_oil: 'electrical_oil',
  oil_electric: 'electrical_oil',
  modern: 'modern',
  information_age: 'modern',
};

const DEPOSIT_ALIASES = {
  coal: 'coal',
  iron_ore: 'iron_ore',
  iron: 'iron_ore',
  oil: 'oil',
  crude_oil: 'oil',
  stone: 'stone',
  timber: 'timber',
  wood: 'timber',
  clay: 'clay',
  copper_ore: 'copper_ore',
  copper: 'copper_ore',
  uranium: 'uranium',
  uranium_ore: 'uranium',
  fertile: 'fertile',
  bauxite: 'bauxite',
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeEraId(eraId) {
  const key = String(eraId || '').trim().toLowerCase();
  return ERA_ALIASES[key] || null;
}

function normalizeDepositId(depositId) {
  const key = String(depositId || '').trim().toLowerCase();
  return DEPOSIT_ALIASES[key] || null;
}

/** Shared drafting frame corner ticks for 320x88 era banners. */
function bannerDraftingFrame() {
  return `
  <rect x="0.75" y="0.75" width="318.5" height="86.5" rx="7.5" fill="none" stroke="${PALETTE.stoneMid}" stroke-width="1" opacity="0.75"/>
  <path d="M8 14V8h6M312 14V8h-6M8 74v6h6M312 74v6h-6" fill="none" stroke="${PALETTE.brass}" stroke-width="1" opacity="0.65"/>`;
}

/**
 * Architectural panorama banner (320x88) tailored to each of the 6 historical eras.
 * @param {string} eraId
 * @param {{className?:string, title?:string}} [opts]
 * @returns {string} inline SVG markup
 */
export function getEraBannerSvg(eraId, opts = {}) {
  const norm = normalizeEraId(eraId);
  const cls = esc(opts.className || 'ni-era-banner-svg');
  const titleTag = opts.title ? `<title>${esc(opts.title)}</title>` : '';
  const gradKey = norm || 'fallback';

  let defs = '';
  let scene = '';

  switch (norm) {
    case 'stone':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="62%" stop-color="#2c241d"/>
        <stop offset="100%" stop-color="#4d3724"/>
      </linearGradient>`;
      scene = `
      <!-- Low ochre sun & horizon ridges -->
      <circle cx="268" cy="27" r="13" fill="${PALETTE.ochre}" opacity="0.34"/>
      <circle cx="268" cy="27" r="7" fill="${PALETTE.brass}" opacity="0.58"/>
      <path d="M0 58L44 43L86 52L142 39L196 51L256 42L320 55V88H0Z" fill="#231f1b"/>
      <path d="M0 66Q84 60 166 65T320 63V88H0Z" fill="${PALETTE.charcoal}"/>
      <!-- Flint quarry terraced outcrop (left) -->
      <polygon points="10,69 24,49 58,47 72,69" fill="${PALETTE.stoneDark}" stroke="${PALETTE.stoneLight}" stroke-width="0.9"/>
      <path d="M22 56h36M17 62h48" stroke="${PALETTE.muted}" stroke-width="1" opacity="0.75"/>
      <polygon points="28,47 36,41 46,47" fill="${PALETTE.stoneMid}"/>
      <polygon points="48,54 55,49 61,54" fill="${PALETTE.stoneLight}" opacity="0.7"/>
      <!-- Standing megalith trilithons (center-left) -->
      <g fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.6" stroke-opacity="0.35">
        <rect x="92" y="34" width="7" height="33" rx="1"/>
        <rect x="108" y="36" width="7" height="31" rx="1"/>
        <rect x="89" y="30" width="29" height="6" rx="1.2" fill="${PALETTE.stoneLight}"/>
        <rect x="128" y="42" width="6" height="25" rx="1"/>
        <rect x="139" y="45" width="5.5" height="22" rx="1"/>
        <rect x="125" y="39" width="22" height="4.5" rx="1" fill="${PALETTE.stoneLight}"/>
      </g>
      <!-- Winding dirt trail -->
      <path d="M18 86Q96 74 162 79T304 75" fill="none" stroke="${PALETTE.ochre}" stroke-width="4.5" stroke-linecap="round" opacity="0.45"/>
      <path d="M18 86Q96 74 162 79T304 75" fill="none" stroke="${PALETTE.cream}" stroke-width="0.9" stroke-dasharray="4 4" opacity="0.5"/>
      <!-- Thatched timber & mudbrick huts (right) -->
      <g>
        <rect x="190" y="54" width="24" height="14" rx="1" fill="${PALETTE.elevated}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <polygon points="186,55 202,41 218,55" fill="${PALETTE.timber}" stroke="${PALETTE.ochre}" stroke-width="0.8"/>
        <rect x="199" y="60" width="6" height="8" rx="1" fill="${PALETTE.deep}"/>
        <rect x="234" y="51" width="28" height="16" rx="1" fill="${PALETTE.elevated}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <polygon points="229,52 248,36 267,52" fill="${PALETTE.timberLight}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
        <rect x="245" y="58" width="6" height="9" rx="1" fill="${PALETTE.deep}"/>
        <!-- Campfire hearth & smoke wisps -->
        <circle cx="225" cy="67" r="3" fill="${PALETTE.vermilion}"/>
        <circle cx="225" cy="66" r="1.6" fill="${PALETTE.brass}"/>
        <path d="M225 61Q222 55 227 49Q230 44 226 39" fill="none" stroke="${PALETTE.cream}" stroke-width="1" opacity="0.4"/>
      </g>
      <!-- Pine silhouettes -->
      <g fill="${PALETTE.signalGreenDark}" opacity="0.85">
        <polygon points="286,65 294,43 302,65"/>
        <polygon points="296,66 305,47 314,66"/>
        <polygon points="75,67 81,51 87,67"/>
      </g>`;
      break;

    case 'bronze_iron':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="58%" stop-color="#2e2219"/>
        <stop offset="100%" stop-color="#5c361d"/>
      </linearGradient>`;
      scene = `
      <!-- Warm bronze horizon -->
      <path d="M0 57L62 45L124 55L210 42L276 50L320 46V88H0Z" fill="#231e19"/>
      <!-- Stepped copper pit (left) -->
      <polygon points="8,74 22,52 84,52 96,74" fill="${PALETTE.stoneDark}"/>
      <path d="M18 59h66M14 66h74" stroke="${PALETTE.terracotta}" stroke-width="1.6"/>
      <path d="M28 63h18M56 56h14" stroke="${PALETTE.signalGreen}" stroke-width="1.4" opacity="0.8"/>
      <!-- Bronze smelter kiln & furnace glow (center-left) -->
      <g>
        <path d="M108 70L116 36h18l8 34Z" fill="${PALETTE.elevated}" stroke="${PALETTE.brass}" stroke-width="1"/>
        <rect x="120" y="25" width="10" height="12" fill="${PALETTE.stoneMid}"/>
        <path d="M125 23Q129 16 123 11Q132 8 138 12" fill="none" stroke="${PALETTE.cream}" stroke-width="1.3" opacity="0.5"/>
        <path d="M119 70v-11a6 6 0 0 1 12 0v11Z" fill="${PALETTE.vermilion}"/>
        <path d="M122 70v-7a3 3 0 0 1 6 0v7Z" fill="${PALETTE.brassLight}"/>
        <!-- Stacked bronze ingots -->
        <polygon points="145,70 148,65 156,65 159,70" fill="${PALETTE.brass}"/>
        <polygon points="150,65 153,60 161,60 164,65" fill="${PALETTE.brassDark}"/>
      </g>
      <!-- River channel & arched cut-stone bridge (right) -->
      <rect x="172" y="72" width="148" height="16" fill="#263138"/>
      <path d="M182 80h32M234 83h44M286 78h24" stroke="${PALETTE.brass}" stroke-width="0.9" opacity="0.38"/>
      <path d="M168 62H320v12h-16a18 11 0 0 0-36 0h-14a18 11 0 0 0-36 0h-14a18 11 0 0 0-36 0Z" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M168 59H320" stroke="${PALETTE.cream}" stroke-width="1.6"/>
      <g stroke="${PALETTE.stoneDark}" stroke-width="0.9">
        <path d="M190 59v4M214 59v4M238 59v4M262 59v4M286 59v4M310 59v4"/>
      </g>
      <!-- Stone road leading to bridge -->
      <path d="M0 74H172" stroke="${PALETTE.stoneMid}" stroke-width="5"/>
      <path d="M0 74H172" stroke="${PALETTE.cream}" stroke-width="0.9" stroke-dasharray="5 4" opacity="0.55"/>`;
      break;

    case 'medieval_steam':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="60%" stop-color="#26231e"/>
        <stop offset="100%" stop-color="#3e3326"/>
      </linearGradient>`;
      scene = `
      <!-- Rolling hills -->
      <path d="M0 62Q72 44 150 56T320 50V88H0Z" fill="#211e1a"/>
      <!-- Timber sawmill & waterwheel (left) -->
      <g>
        <rect x="16" y="45" width="46" height="25" fill="${PALETTE.timber}" stroke="${PALETTE.cream}" stroke-width="0.8" stroke-opacity="0.45"/>
        <polygon points="11,46 39,28 67,46" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
        <path d="M16 45l46 25M62 45L16 70" stroke="${PALETTE.deep}" stroke-width="0.9" opacity="0.6"/>
        <rect x="26" y="53" width="9" height="8" fill="${PALETTE.brassLight}" opacity="0.8"/>
        <!-- Waterwheel -->
        <circle cx="67" cy="64" r="11" fill="none" stroke="${PALETTE.brass}" stroke-width="2"/>
        <circle cx="67" cy="64" r="3" fill="${PALETTE.cream}"/>
        <path d="M67 53v22M56 64h22M59 56l16 16M75 56L59 72" stroke="${PALETTE.brassDark}" stroke-width="1.2"/>
      </g>
      <!-- Multi-arch stone viaduct (center) -->
      <g>
        <rect x="86" y="48" width="144" height="6" fill="${PALETTE.stoneLight}"/>
        <path d="M86 54h144v20h-10a15 14 0 0 0-30 0h-8a15 14 0 0 0-30 0h-8a15 14 0 0 0-30 0h-8a15 14 0 0 0-20 0Z" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
        <path d="M86 47H230" stroke="${PALETTE.cream}" stroke-width="1.2"/>
        <!-- Early steam tram/wagon on viaduct -->
        <rect x="128" y="38" width="26" height="9" rx="1.5" fill="${PALETTE.vermilion}"/>
        <rect x="155" y="39" width="18" height="8" rx="1.5" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
        <rect x="167" y="32" width="4" height="7" fill="${PALETTE.stoneDark}"/>
        <circle cx="169" cy="27" r="3.5" fill="${PALETTE.cream}" opacity="0.45"/>
        <circle cx="163" cy="23" r="4.5" fill="${PALETTE.cream}" opacity="0.3"/>
      </g>
      <!-- Early steam boiler house (right) -->
      <g>
        <rect x="240" y="42" width="54" height="28" fill="${PALETTE.elevated}" stroke="${PALETTE.muted}" stroke-width="0.9"/>
        <polygon points="236,42 267,29 298,42" fill="${PALETTE.vermilionDark}"/>
        <rect x="278" y="16" width="9" height="26" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
        <circle cx="283" cy="11" r="4" fill="${PALETTE.cream}" opacity="0.45"/>
        <circle cx="291" cy="8" r="5" fill="${PALETTE.cream}" opacity="0.3"/>
        <rect x="247" y="49" width="18" height="12" rx="5" fill="${PALETTE.stoneMid}" stroke="${PALETTE.brass}" stroke-width="1"/>
        <circle cx="256" cy="55" r="2.5" fill="${PALETTE.vermilion}"/>
      </g>
      <rect x="0" y="72" width="320" height="16" fill="${PALETTE.charcoal}"/>
      <path d="M0 75H320" stroke="${PALETTE.stoneMid}" stroke-width="1.2"/>`;
      break;

    case 'industrial':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="55%" stop-color="#2b211b"/>
        <stop offset="100%" stop-color="#4e2e1d"/>
      </linearGradient>`;
      scene = `
      <!-- Industrial skyline haze -->
      <rect x="0" y="68" width="320" height="20" fill="${PALETTE.charcoal}"/>
      <!-- Brick worker tenements (left) -->
      <g>
        <rect x="12" y="34" width="36" height="36" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
        <rect x="10" y="32" width="40" height="3" fill="${PALETTE.stoneDark}"/>
        <rect x="52" y="42" width="32" height="28" fill="#7c2a17" stroke="${PALETTE.deep}" stroke-width="0.9"/>
        <g fill="${PALETTE.brassLight}" opacity="0.82">
          <rect x="17" y="40" width="4" height="5"/><rect x="26" y="40" width="4" height="5"/><rect x="35" y="40" width="4" height="5"/>
          <rect x="17" y="50" width="4" height="5"/><rect x="26" y="50" width="4" height="5"/><rect x="35" y="50" width="4" height="5"/>
          <rect x="58" y="48" width="4" height="5"/><rect x="67" y="48" width="4" height="5"/><rect x="75" y="48" width="4" height="5"/>
        </g>
      </g>
      <!-- Coal shaft headframe (center-left) -->
      <g stroke="${PALETTE.muted}" stroke-width="1.4" fill="none">
        <path d="M98 70L110 24L122 70M103 48h14M106 36h8M110 24L134 52"/>
        <circle cx="110" cy="24" r="5" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      </g>
      <rect x="96" y="56" width="28" height="14" fill="${PALETTE.elevated}" stroke="${PALETTE.stoneMid}" stroke-width="0.9"/>
      <!-- Blast furnace & hot-blast stoves (center-right) -->
      <g>
        <rect x="152" y="28" width="12" height="42" rx="4" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
        <rect x="167" y="24" width="12" height="46" rx="4" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
        <path d="M184 70l5-38h16l5 38Z" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
        <path d="M160 28Q178 16 197 32" fill="none" stroke="${PALETTE.muted}" stroke-width="1.8"/>
        <rect x="192" y="14" width="10" height="18" fill="${PALETTE.charcoal}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <circle cx="198" cy="10" r="4" fill="${PALETTE.cream}" opacity="0.4"/>
        <circle cx="207" cy="7" r="5.5" fill="${PALETTE.cream}" opacity="0.28"/>
        <rect x="191" y="58" width="12" height="12" fill="${PALETTE.vermilion}"/>
        <rect x="194" y="61" width="6" height="9" fill="${PALETTE.brass}"/>
      </g>
      <!-- Iron railway & steam locomotive (foreground right) -->
      <path d="M0 73H320" stroke="${PALETTE.stoneLight}" stroke-width="2"/>
      <path d="M0 76H320" stroke="${PALETTE.stoneDark}" stroke-width="1.5" stroke-dasharray="4 3"/>
      <g transform="translate(224, 52)">
        <circle cx="62" cy="3" r="3.5" fill="${PALETTE.cream}" opacity="0.55"/>
        <circle cx="54" cy="0" r="4.5" fill="${PALETTE.cream}" opacity="0.38"/>
        <rect x="6" y="6" width="18" height="13" rx="1" fill="${PALETTE.vermilion}"/>
        <rect x="10" y="8.5" width="8" height="5" fill="${PALETTE.brassLight}"/>
        <rect x="24" y="9" width="42" height="10" rx="2" fill="${PALETTE.deep}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
        <rect x="42" y="5" width="7" height="4" rx="2" fill="${PALETTE.brass}"/>
        <rect x="58" y="4" width="5" height="6" fill="${PALETTE.stoneDark}"/>
        <g fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.9">
          <circle cx="15" cy="20" r="3.2"/><circle cx="32" cy="20" r="3.8"/><circle cx="44" cy="20" r="3.8"/><circle cx="58" cy="20.5" r="2.8"/>
        </g>
        <path d="M31 20h15" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      </g>`;
      break;

    case 'electrical_oil':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="60%" stop-color="#22252a"/>
        <stop offset="100%" stop-color="#3c3124"/>
      </linearGradient>`;
      scene = `
      <rect x="0" y="68" width="320" height="20" fill="${PALETTE.charcoal}"/>
      <!-- Oil derricks & storage tanks (left) -->
      <g stroke="${PALETTE.muted}" stroke-width="1.2" fill="none">
        <path d="M22 68L31 18L40 68M25 52h12M27 38h8M29 26h4M24 60l14-14M38 60L24 46"/>
        <path d="M54 68L61 28L68 68M56 52h10M58 40h6"/>
      </g>
      <rect x="74" y="52" width="24" height="16" rx="2" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.7" stroke-opacity="0.5"/>
      <rect x="74" y="57" width="24" height="3" fill="${PALETTE.brass}"/>
      <!-- High-voltage transmission pylons & sagging lines (center) -->
      <g stroke="${PALETTE.cream}" stroke-width="1.1" fill="none" opacity="0.85">
        <path d="M118 68L126 18L134 68M112 28h28M115 40h22M121 52h10"/>
        <path d="M204 68L212 18L220 68M198 28h28M201 40h22M207 52h10"/>
      </g>
      <path d="M112 28Q156 38 198 28M140 28Q184 38 226 28M115 40Q158 49 201 40" fill="none" stroke="${PALETTE.brass}" stroke-width="0.9" opacity="0.72"/>
      <!-- Precast panel apartment blocks (center-right) -->
      <g>
        <rect x="148" y="34" width="44" height="34" fill="${PALETTE.elevated}" stroke="${PALETTE.muted}" stroke-width="0.9"/>
        <path d="M148 45h44M148 56h44M162 34v34M177 34v34" stroke="${PALETTE.stoneDark}" stroke-width="0.9"/>
        <g fill="${PALETTE.brassLight}" opacity="0.82">
          <rect x="152" y="38" width="6" height="4"/><rect x="166" y="38" width="6" height="4"/><rect x="181" y="38" width="6" height="4"/>
          <rect x="152" y="49" width="6" height="4"/><rect x="166" y="49" width="6" height="4"/><rect x="181" y="49" width="6" height="4"/>
        </g>
        <rect x="236" y="26" width="48" height="42" fill="${PALETTE.stoneDark}" stroke="${PALETTE.muted}" stroke-width="0.9"/>
        <g fill="${PALETTE.brassLight}" opacity="0.78">
          <rect x="242" y="32" width="7" height="4"/><rect x="255" y="32" width="7" height="4"/><rect x="268" y="32" width="7" height="4"/>
          <rect x="242" y="42" width="7" height="4"/><rect x="255" y="42" width="7" height="4"/><rect x="268" y="42" width="7" height="4"/>
          <rect x="242" y="52" width="7" height="4"/><rect x="255" y="52" width="7" height="4"/><rect x="268" y="52" width="7" height="4"/>
        </g>
      </g>
      <!-- Electrified rail & catenary -->
      <path d="M0 73H320" stroke="${PALETTE.stoneLight}" stroke-width="2.2"/>
      <path d="M0 57H320" stroke="${PALETTE.muted}" stroke-width="0.8" stroke-dasharray="3 2"/>
      <g transform="translate(104, 60)">
        <rect x="0" y="2" width="74" height="10" rx="2" fill="${PALETTE.cream}"/>
        <rect x="0" y="7.5" width="74" height="2.4" fill="${PALETTE.vermilion}"/>
        <g fill="${PALETTE.deep}">
          <rect x="7" y="4" width="9" height="2.8" rx="0.6"/><rect x="20" y="4" width="9" height="2.8" rx="0.6"/>
          <rect x="33" y="4" width="9" height="2.8" rx="0.6"/><rect x="46" y="4" width="9" height="2.8" rx="0.6"/>
          <rect x="59" y="4" width="10" height="2.8" rx="0.6"/>
        </g>
        <path d="M18 2l5-5-4-2h9" fill="none" stroke="${PALETTE.brass}" stroke-width="1.2"/>
        <circle cx="72" cy="8.5" r="1.4" fill="${PALETTE.brassLight}"/>
      </g>`;
      break;

    case 'modern':
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="55%" stop-color="#1e2429"/>
        <stop offset="100%" stop-color="#2c3336"/>
      </linearGradient>`;
      scene = `
      <rect x="0" y="68" width="320" height="20" fill="${PALETTE.charcoal}"/>
      <!-- Technical University colonnaded facade (left) -->
      <g>
        <rect x="14" y="38" width="66" height="30" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="0.9" stroke-opacity="0.7"/>
        <polygon points="10,38 47,24 84,38" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
        <g fill="${PALETTE.cream}" opacity="0.85">
          <rect x="20" y="41" width="4" height="23"/><rect x="31" y="41" width="4" height="23"/>
          <rect x="42" y="41" width="4" height="23"/><rect x="53" y="41" width="4" height="23"/>
          <rect x="64" y="41" width="4" height="23"/>
        </g>
        <circle cx="47" cy="33" r="2.8" fill="${PALETTE.brass}"/>
      </g>
      <!-- Nuclear containment dome & cooling tower silhouette (center) -->
      <g>
        <path d="M104 68Q110 48 106 32h22Q124 48 130 68Z" fill="${PALETTE.stoneMid}" stroke="${PALETTE.muted}" stroke-width="0.9"/>
        <path d="M117 28Q120 20 115 14Q123 11 129 15" fill="none" stroke="${PALETTE.cream}" stroke-width="1.2" opacity="0.4"/>
        <path d="M138 68V44a20 18 0 0 1 40 0v24Z" fill="${PALETTE.cream}" fill-opacity="0.9" stroke="${PALETTE.deep}" stroke-width="1"/>
        <path d="M138 47h40" stroke="${PALETTE.brass}" stroke-width="2"/>
        <path d="M148 44a10 10 0 0 1 20 0" fill="none" stroke="${PALETTE.stoneMid}" stroke-width="1"/>
      </g>
      <!-- Solar array panels (center-right) -->
      <g>
        <polygon points="190,64 198,49 224,49 216,64" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
        <path d="M194 56.5h26M206 49l-6 15M215 49l-6 15" stroke="${PALETTE.brassLight}" stroke-width="0.7" opacity="0.75"/>
        <path d="M203 64v4M211 64v4" stroke="${PALETTE.muted}" stroke-width="1.3"/>
        <polygon points="228,64 236,49 262,49 254,64" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
        <path d="M232 56.5h26M244 49l-6 15M253 49l-6 15" stroke="${PALETTE.brassLight}" stroke-width="0.7" opacity="0.75"/>
        <path d="M241 64v4M249 64v4" stroke="${PALETTE.muted}" stroke-width="1.3"/>
      </g>
      <!-- Modern highrise backdrop (far right) -->
      <rect x="272" y="20" width="22" height="48" fill="${PALETTE.stoneDark}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
      <rect x="296" y="30" width="16" height="38" fill="${PALETTE.elevated}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
      <path d="M283 20v-8" stroke="${PALETTE.brass}" stroke-width="1.2"/>
      <!-- Elevated maglev guideway & high-speed train (foreground) -->
      <rect x="0" y="72" width="320" height="4.5" fill="${PALETTE.stoneMid}"/>
      <rect x="0" y="70.5" width="320" height="1.6" fill="${PALETTE.signalGreen}"/>
      <path d="M40 76v12M120 76v12M200 76v12M280 76v12" stroke="${PALETTE.stoneDark}" stroke-width="3.5"/>
      <g transform="translate(154, 59)">
        <path d="M0 3h92c11 0 18 4 22 8.5H0Z" fill="${PALETTE.cream}"/>
        <path d="M0 8h112l1.5 2H0Z" fill="${PALETTE.signalGreen}"/>
        <path d="M0 7h110" stroke="${PALETTE.brass}" stroke-width="1.1"/>
        <path d="M84 4.5h14l7 3.2H84Z" fill="${PALETTE.deep}"/>
        <g fill="${PALETTE.deep}">
          <rect x="8" y="4.5" width="12" height="2.4" rx="0.6"/><rect x="24" y="4.5" width="12" height="2.4" rx="0.6"/>
          <rect x="40" y="4.5" width="12" height="2.4" rx="0.6"/><rect x="56" y="4.5" width="12" height="2.4" rx="0.6"/>
        </g>
        <circle cx="110" cy="9.2" r="1.4" fill="${PALETTE.brassLight}"/>
      </g>`;
      break;

    default:
      // Clean Railhead Dispatch frontier survey fallback
      defs = `
      <linearGradient id="niSky_${gradKey}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${PALETTE.deep}"/>
        <stop offset="100%" stop-color="${PALETTE.elevated}"/>
      </linearGradient>`;
      scene = `
      <!-- Architectural drafting grid & topographic contours -->
      <g stroke="${PALETTE.stoneDark}" stroke-width="0.8" opacity="0.7">
        <path d="M40 0v88M80 0v88M120 0v88M160 0v88M200 0v88M240 0v88M280 0v88"/>
        <path d="M0 22h320M0 44h320M0 66h320"/>
      </g>
      <path d="M0 64Q80 42 160 56T320 48" fill="none" stroke="${PALETTE.muted}" stroke-width="1.2" opacity="0.7"/>
      <path d="M0 74Q90 54 176 66T320 60" fill="none" stroke="${PALETTE.brass}" stroke-width="1" stroke-dasharray="4 3" opacity="0.7"/>
      <!-- Survey compass rose -->
      <g transform="translate(160, 44)">
        <circle r="18" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="1.2"/>
        <circle r="13" fill="none" stroke="${PALETTE.muted}" stroke-width="0.7" stroke-dasharray="2 2"/>
        <polygon points="0,-15 3,-3 15,0 3,3 0,15 -3,3 -15,0 -3,-3" fill="${PALETTE.cream}" opacity="0.9"/>
        <polygon points="0,-15 3,-3 0,0" fill="${PALETTE.vermilion}"/>
        <circle r="2.2" fill="${PALETTE.brass}"/>
      </g>`;
      break;
  }

  return `<svg class="${cls}" viewBox="0 0 320 88" width="320" height="88" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${titleTag}<defs>${defs}</defs><rect width="320" height="88" rx="8" fill="url(#niSky_${gradKey})"/>${scene}${bannerDraftingFrame()}</svg>`;
}

/** Shared isometric plinth base for 64x64 nation building icons. */
function isoPlinth(accentStroke = PALETTE.stoneMid) {
  return `
  <polygon points="32,57 6,44 32,31 58,44" fill="${PALETTE.elevated}" stroke="${accentStroke}" stroke-width="1.2"/>
  <polygon points="6,44 32,57 32,60 6,47" fill="${PALETTE.deep}"/>
  <polygon points="58,44 32,57 32,60 58,47" fill="${PALETTE.charcoal}"/>`;
}

/**
 * Isometric-style SVG icon (64x64) for key nation buildings with category-based fallbacks.
 * @param {string} buildingId
 * @param {string} [category='industry']
 * @returns {string} inline SVG markup
 */
export function getNationBuildingSvg(buildingId, category = 'industry') {
  const id = String(buildingId || '').trim().toLowerCase();
  const cat = String(category || 'industry').trim().toLowerCase();

  let art = '';
  switch (id) {
    case 'timber_camp':
      art = `${isoPlinth(PALETTE.timberLight)}
      <!-- Lean-to timber shed -->
      <polygon points="18,41 32,48 32,35 18,28" fill="${PALETTE.timber}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,48 44,42 44,29 32,35" fill="${PALETTE.timberLight}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="15,28 32,36 47,28 30,20" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <!-- Stacked timber logs -->
      <g fill="${PALETTE.timber}" stroke="${PALETTE.cream}" stroke-width="0.7">
        <circle cx="39" cy="46" r="2.6"/><circle cx="44" cy="44" r="2.6"/><circle cx="41.5" cy="41.5" r="2.6"/>
      </g>
      <!-- Pine tree -->
      <polygon points="18,37 22,22 26,37" fill="${PALETTE.signalGreen}" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'flint_quarry':
      art = `${isoPlinth(PALETTE.stoneLight)}
      <!-- Stepped stone quarry excavation -->
      <polygon points="14,42 32,51 50,42 32,33" fill="${PALETTE.stoneDark}" stroke="${PALETTE.stoneLight}" stroke-width="0.9"/>
      <polygon points="20,42 32,48 44,42 32,36" fill="${PALETTE.deep}" stroke="${PALETTE.muted}" stroke-width="0.8"/>
      <!-- Flint rock shelf & wooden jib crane -->
      <polygon points="14,36 26,30 34,34 22,40" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M42 42V22l-13 6" fill="none" stroke="${PALETTE.brass}" stroke-width="2" stroke-linecap="round"/>
      <path d="M29 28v10" stroke="${PALETTE.cream}" stroke-width="1"/>
      <polygon points="26,38 32,38 29,43" fill="${PALETTE.muted}"/>`;
      break;

    case 'clay_pit':
      art = `${isoPlinth(PALETTE.terracotta)}
      <!-- Terracotta clay excavation terraces -->
      <polygon points="14,43 32,52 50,43 32,34" fill="${PALETTE.terracotta}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="21,43 32,48.5 43,43 32,37.5" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.ochre}" stroke-width="0.8"/>
      <!-- Stacked drying bricks & ramp -->
      <rect x="37" y="32" width="11" height="6" rx="0.8" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="39" y="27" width="9" height="5" rx="0.8" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M18 39l12-6" stroke="${PALETTE.timberLight}" stroke-width="2.4" stroke-linecap="round"/>`;
      break;

    case 'mudbrick_huts':
      art = `${isoPlinth(PALETTE.ochre)}
      <!-- Back hut -->
      <polygon points="26,36 38,42 38,29 26,23" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="38,42 49,36 49,23 38,29" fill="${PALETTE.terracotta}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="24,23 38,30 51,23 37,16" fill="${PALETTE.timberLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Front hut -->
      <polygon points="15,43 27,49 27,36 15,30" fill="${PALETTE.cream}" fill-opacity="0.85" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="27,49 38,43 38,30 27,36" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="13,30 27,37 40,30 26,23" fill="${PALETTE.timber}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="20" y="40" width="4" height="6" fill="${PALETTE.deep}"/>`;
      break;

    case 'elder_circle':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Standing stone ring -->
      <g fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9">
        <rect x="29" y="22" width="6" height="14" rx="1"/>
        <rect x="17" y="29" width="5.5" height="13" rx="1"/>
        <rect x="41.5" y="29" width="5.5" height="13" rx="1"/>
        <rect x="21" y="38" width="5" height="10" rx="1"/>
        <rect x="38" y="38" width="5" height="10" rx="1"/>
      </g>
      <!-- Central council hearth fire -->
      <ellipse cx="32" cy="42" rx="6" ry="3.2" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <path d="M32 33c3 3 4 5.5 0 8.5c-4-3-3-5.5 0-8.5Z" fill="${PALETTE.vermilion}"/>
      <path d="M32 36c1.5 1.8 2 3.2 0 5c-2-1.8-1.5-3.2 0-5Z" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'copper_mine':
      art = `${isoPlinth(PALETTE.brassDark)}
      <!-- Rock hillside & timber mine portal -->
      <polygon points="14,42 26,22 46,24 52,42 32,50" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M24 44V31h14v13" fill="${PALETTE.deep}" stroke="${PALETTE.timberLight}" stroke-width="2.2"/>
      <!-- Copper-green patina & bronze ore vein -->
      <path d="M18 35l6-5M41 29l6 6" stroke="${PALETTE.signalGreen}" stroke-width="2" stroke-linecap="round"/>
      <circle cx="44" cy="36" r="2.2" fill="${PALETTE.brass}"/>
      <!-- Mine rail & ore cart -->
      <path d="M31 44l10 6" stroke="${PALETTE.muted}" stroke-width="1.4"/>
      <polygon points="34,42 42,42 40,46 36,46" fill="${PALETTE.brassDark}" stroke="${PALETTE.cream}" stroke-width="0.7"/>`;
      break;

    case 'bronze_foundry':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Cupola smelter body -->
      <path d="M20 45l4-22h16l4 22l-12 6Z" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <rect x="27" y="13" width="10" height="11" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <!-- Glowing molten hearth -->
      <path d="M27 46v-9a5 5 0 0 1 10 0v9Z" fill="${PALETTE.vermilion}"/>
      <path d="M29.5 46v-5.5a2.5 2.5 0 0 1 5 0V46Z" fill="${PALETTE.brassLight}"/>
      <!-- Cast bronze ingots -->
      <polygon points="41,45 45,42 52,44 48,47" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <polygon points="41,41 45,38 52,40 48,43" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>`;
      break;

    case 'coal_shaft':
      art = `${isoPlinth(PALETTE.stoneMid)}
      <!-- Coal hopper house -->
      <polygon points="16,44 30,50 30,38 16,32" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="30,50 42,44 42,32 30,38" fill="${PALETTE.elevated}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Steel A-frame headframe & winding sheave wheel -->
      <path d="M24 44L33 14L42 44M27 32h12M33 14L50 38" fill="none" stroke="${PALETTE.cream}" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="33" cy="15" r="5" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="1.6"/>
      <circle cx="33" cy="15" r="1.4" fill="${PALETTE.brass}"/>`;
      break;

    case 'iron_mine':
      art = `${isoPlinth(PALETTE.terracotta)}
      <!-- Terraced rust-red iron pit -->
      <polygon points="12,42 32,52 52,42 32,32" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="20,42 32,48 44,42 32,36" fill="${PALETTE.deep}" stroke="${PALETTE.terracotta}" stroke-width="0.9"/>
      <!-- Heavy ore tipple & chute -->
      <polygon points="20,33 34,26 44,31 30,38" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M24 35v10M40 33v10" stroke="${PALETTE.muted}" stroke-width="1.8"/>
      <rect x="25" y="21" width="14" height="8" rx="1" fill="${PALETTE.vermilion}" stroke="${PALETTE.cream}" stroke-width="0.8"/>`;
      break;

    case 'blast_furnace':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Hot-blast stoves -->
      <rect x="16" y="20" width="8" height="26" rx="3" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="25" y="17" width="8" height="29" rx="3" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Main blast furnace shaft -->
      <path d="M35 48l3-28h12l3 28l-9 4Z" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <path d="M29 17Q37 10 44 20" fill="none" stroke="${PALETTE.cream}" stroke-width="1.6"/>
      <!-- Slag furnace glow -->
      <rect x="40" y="39" width="8" height="9" fill="${PALETTE.vermilion}"/>
      <rect x="42" y="42" width="4" height="6" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'brick_apartments':
      art = `${isoPlinth(PALETTE.vermilionDark)}
      <!-- Isometric brick tenement block -->
      <polygon points="16,44 32,52 32,24 16,16" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,52 48,44 48,16 32,24" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="15,16 32,24 49,16 32,8" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <!-- Lit drafting windows -->
      <g fill="${PALETTE.brassLight}">
        <rect x="19" y="22" width="3.5" height="4.5"/><rect x="25" y="25" width="3.5" height="4.5"/>
        <rect x="19" y="31" width="3.5" height="4.5"/><rect x="25" y="34" width="3.5" height="4.5"/>
        <rect x="36" y="25" width="3.5" height="4.5"/><rect x="42" y="22" width="3.5" height="4.5"/>
        <rect x="36" y="34" width="3.5" height="4.5"/><rect x="42" y="31" width="3.5" height="4.5"/>
      </g>`;
      break;

    case 'prefab_panel_block':
      art = `${isoPlinth(PALETTE.muted)}
      <!-- Modular concrete panel block -->
      <polygon points="14,43 34,53 34,20 14,10" fill="${PALETTE.cream}" fill-opacity="0.88" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="34,53 50,45 50,12 34,20" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="14,10 34,20 50,12 30,4" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Panel seam grid & windows -->
      <path d="M14 21l20 10M14 32l20 10M24 15v33" stroke="${PALETTE.stoneDark}" stroke-width="0.9"/>
      <g fill="${PALETTE.charcoal}">
        <rect x="17" y="16" width="5" height="3.5"/><rect x="26" y="20.5" width="5" height="3.5"/>
        <rect x="17" y="27" width="5" height="3.5"/><rect x="26" y="31.5" width="5" height="3.5"/>
        <rect x="17" y="38" width="5" height="3.5"/><rect x="26" y="42.5" width="5" height="3.5"/>
      </g>
      <rect x="38" y="24" width="8" height="3" fill="${PALETTE.brass}"/>
      <rect x="38" y="34" width="8" height="3" fill="${PALETTE.brass}"/>`;
      break;

    case 'modern_highrise':
      art = `${isoPlinth(PALETTE.slateBlue)}
      <!-- Tall stepped glass & cream tower -->
      <polygon points="20,46 32,52 32,12 20,6" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="32,52 44,46 44,6 32,12" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="20,6 32,12 44,6 32,2" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <!-- Curtain-wall horizontal mullions -->
      <g stroke="${PALETTE.deep}" stroke-width="0.8" opacity="0.7">
        <path d="M20 14l12 6l12-6M20 22l12 6l12-6M20 30l12 6l12-6M20 38l12 6l12-6"/>
      </g>
      <path d="M32 2v-1" stroke="${PALETTE.brassLight}" stroke-width="1.8"/>`;
      break;

    case 'masonry_school':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Stone-and-brick schoolhouse -->
      <polygon points="15,43 32,51 32,31 15,23" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,51 49,43 49,23 32,31" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="13,24 32,14 51,24 32,32" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <!-- Bell cupola & clock -->
      <rect x="28" y="9" width="8" height="8" rx="1" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="26,10 32,4 38,10" fill="${PALETTE.brass}"/>
      <circle cx="32" cy="13" r="1.8" fill="${PALETTE.deep}"/>
      <g fill="${PALETTE.brassLight}">
        <rect x="19" y="31" width="4" height="6"/><rect x="25" y="34" width="4" height="6"/>
        <rect x="36" y="34" width="4" height="6"/><rect x="42" y="31" width="4" height="6"/>
      </g>`;
      break;

    case 'technical_university':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Grand engineering hall with colonnade & dome -->
      <polygon points="12,43 32,53 32,30 12,20" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,53 52,43 52,20 32,30" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="11,20 32,30 53,20 32,11" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <!-- Observatory / drafting dome -->
      <path d="M23 18a9 8 0 0 1 18 0Z" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Columns -->
      <g stroke="${PALETTE.deep}" stroke-width="1.3">
        <path d="M16 25v18M21 27.5v18M26 30v18"/>
      </g>
      <circle cx="42" cy="36" r="3" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'research_institute':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Modernist sawtooth lab wing -->
      <polygon points="14,44 34,53 34,31 14,22" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="34,53 50,44 50,22 34,31" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="14,22 24,15 34,24 44,17 50,22 34,31" fill="${PALETTE.stoneDark}" stroke="${PALETTE.signalGreen}" stroke-width="1"/>
      <!-- Signal-green telemetry band & sensor dish -->
      <path d="M14 33l20 9l16-9" fill="none" stroke="${PALETTE.signalGreen}" stroke-width="2.2"/>
      <path d="M40 18v-8" stroke="${PALETTE.cream}" stroke-width="1.4"/>
      <path d="M36 9a5 5 0 0 1 8 0" fill="none" stroke="${PALETTE.brass}" stroke-width="1.4"/>`;
      break;

    case 'oil_derrick':
      art = `${isoPlinth(PALETTE.brassDark)}
      <!-- Tall lattice oil derrick -->
      <path d="M22 47L32 9L42 47M24.5 38h15M27 28h10M29 19h6M24 43l14-14M40 43L26 29" fill="none" stroke="${PALETTE.cream}" stroke-width="1.5" stroke-linejoin="round"/>
      <rect x="29" y="8" width="6" height="3" fill="${PALETTE.vermilion}"/>
      <!-- Crude barrel drum -->
      <rect x="42" y="38" width="9" height="10" rx="1.5" fill="${PALETTE.deep}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <path d="M42 43h9" stroke="${PALETTE.brass}" stroke-width="1"/>`;
      break;

    case 'oil_refinery':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Twin fractionating columns -->
      <rect x="17" y="13" width="8" height="34" rx="3" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="28" y="18" width="8" height="30" rx="3" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M17 22h8M17 31h8M28 27h8M28 36h8" stroke="${PALETTE.vermilion}" stroke-width="1.3"/>
      <!-- Spherical pressure tank & pipe bridge -->
      <path d="M25 24h18v12" fill="none" stroke="${PALETTE.brass}" stroke-width="1.5"/>
      <circle cx="44" cy="40" r="7.5" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M36.8 40h14.4" stroke="${PALETTE.brass}" stroke-width="1.4"/>`;
      break;

    case 'uranium_mine':
      art = `${isoPlinth(PALETTE.mineralOlive)}
      <!-- Deep-shaft reinforced gantry -->
      <polygon points="16,44 32,52 48,44 32,36" fill="${PALETTE.stoneDark}" stroke="${PALETTE.mineralOlive}" stroke-width="1"/>
      <path d="M22 43V20h20v23M22 20l10-7l10 7" fill="none" stroke="${PALETTE.cream}" stroke-width="1.6" stroke-linejoin="round"/>
      <!-- Shielded ore canister & survey beacon -->
      <rect x="27" y="30" width="10" height="13" rx="2" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M27 35h10M27 39h10" stroke="${PALETTE.deep}" stroke-width="1.2"/>
      <circle cx="32" cy="13" r="2.5" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.9"/>`;
      break;

    case 'nuclear_research_lab':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Cooling tower silhouette behind -->
      <path d="M13 43Q17 31 15 20h14Q27 31 31 43Z" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Hemispherical containment dome -->
      <path d="M22 46V31a14 14 0 0 1 28 0v15Z" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M22 33h28" stroke="${PALETTE.brass}" stroke-width="2.2"/>
      <path d="M22 40h28" stroke="${PALETTE.signalGreen}" stroke-width="1.4"/>
      <circle cx="36" cy="24" r="3" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="1"/>`;
      break;

    case 'grain_farm':
      art = `${isoPlinth(PALETTE.ochre)}
      <!-- Golden wheat furrows -->
      <path d="M13 42l12 6M17 39l12 6M21 36l12 6" stroke="${PALETTE.brassLight}" stroke-width="2" stroke-linecap="round"/>
      <!-- Timber barn -->
      <polygon points="15,35 26,40 26,30 15,25" fill="${PALETTE.terracotta}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="14,25 22,19 29,25 22,30" fill="${PALETTE.timberLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Windmill tower & 4 sails -->
      <path d="M35 45l3-21h8l3 21Z" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="36,24 42,17 48,24" fill="${PALETTE.timber}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M33 17l18 12M48 15L36 31" stroke="${PALETTE.cream}" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="42" cy="23" r="1.8" fill="${PALETTE.brass}"/>`;
      break;

    case 'sawmill':
      art = `${isoPlinth(PALETTE.timberLight)}
      <!-- Timber mill shed -->
      <polygon points="14,42 30,50 30,34 14,26" fill="${PALETTE.timber}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="30,50 43,43 43,27 30,34" fill="${PALETTE.timberLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="12,26 29,18 45,27 29,35" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Waterwheel -->
      <circle cx="44" cy="40" r="7.5" fill="none" stroke="${PALETTE.brass}" stroke-width="2"/>
      <path d="M44 32.5v15M36.5 40h15M39 35l10 10M49 35L39 45" stroke="${PALETTE.brassDark}" stroke-width="1.1"/>
      <circle cx="44" cy="40" r="2" fill="${PALETTE.cream}"/>`;
      break;

    case 'brickworks':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Beehive kiln dome & chimney -->
      <path d="M22 45V31a11 10 0 0 1 22 0v14Z" fill="${PALETTE.terracotta}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <rect x="30" y="13" width="6" height="10" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <circle cx="33" cy="9" r="2.8" fill="${PALETTE.cream}" opacity="0.45"/>
      <!-- Glowing kiln firebox -->
      <path d="M29 45v-7a4 4 0 0 1 8 0v7Z" fill="${PALETTE.vermilion}"/>
      <path d="M31 45v-4.5a2 2 0 0 1 4 0V45Z" fill="${PALETTE.brassLight}"/>
      <!-- Stacked red bricks -->
      <rect x="13" y="38" width="9" height="5" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="14" y="33" width="8" height="5" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'stone_granary':
      art = `${isoPlinth(PALETTE.stoneLight)}
      <!-- Twin cylindrical stone grain silos -->
      <rect x="17" y="24" width="13" height="22" rx="2" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="15,25 23.5,14 32,25" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="33" y="27" width="13" height="20" rx="2" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="31,28 39.5,18 48,28" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="37.5" y="38" width="4" height="7" fill="${PALETTE.timber}" stroke="${PALETTE.brass}" stroke-width="0.7"/>`;
      break;

    case 'steel_mill':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Sawtooth rolling mill hall -->
      <polygon points="12,43 34,53 34,33 12,23" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="12,23 19,17 24,23 30,17 34,23 34,33 12,23" fill="${PALETTE.stoneMid}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <!-- Twin smokestacks with brass bands -->
      <rect x="37" y="13" width="6" height="33" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="45" y="18" width="6" height="28" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M37 20h6M45 24h6" stroke="${PALETTE.brass}" stroke-width="1.4"/>
      <circle cx="24" cy="41" r="3" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'power_substation':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Twin high-voltage transformers & ceramic bushings -->
      <rect x="16" y="32" width="12" height="12" rx="1" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="36" y="32" width="12" height="12" rx="1" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M20 32v-6M24 32v-6M40 32v-6M44 32v-6" stroke="${PALETTE.cream}" stroke-width="1.6"/>
      <!-- H-frame gantry -->
      <path d="M22 30V15h20v15M18 19h28" fill="none" stroke="${PALETTE.brass}" stroke-width="1.8"/>
      <circle cx="32" cy="15" r="2.2" fill="${PALETTE.signalGreen}"/>`;
      break;

    case 'coal_power_plant':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Turbine hall -->
      <polygon points="11,43 29,51 29,33 11,25" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="11,25 22,19 32,24 29,33" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Twin cooling towers & flue stack -->
      <path d="M31 46Q34 33 32 21h10Q40 33 43 46Z" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M42 44Q45 31 43 19h10Q51 31 54 44Z" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="23" y="10" width="4.5" height="16" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <circle cx="37" cy="15" r="3" fill="${PALETTE.cream}" opacity="0.5"/>`;
      break;

    case 'oil_power_plant':
      art = `${isoPlinth(PALETTE.brassDark)}
      <!-- Generator hall -->
      <polygon points="12,43 29,51 29,32 12,24" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="29,51 39,45 39,26 29,32" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Twin exhaust stacks -->
      <rect x="17" y="10" width="4.5" height="16" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <rect x="24" y="12" width="4.5" height="15" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <!-- Cylindrical oil storage tanks -->
      <rect x="40" y="30" width="11" height="15" rx="2.5" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M40 36h11" stroke="${PALETTE.vermilion}" stroke-width="2"/>`;
      break;

    case 'nuclear_power_plant':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Twin hyperbolic cooling towers -->
      <path d="M12 43Q16 29 14 15h12Q24 29 28 43Z" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M36 43Q40 29 38 15h12Q48 29 52 43Z" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Central reactor containment dome -->
      <path d="M21 48V34a11 10 0 0 1 22 0v14Z" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M21 36h22" stroke="${PALETTE.signalGreen}" stroke-width="2"/>
      <circle cx="32" cy="11" r="2.2" fill="${PALETTE.brass}" opacity="0.7"/>`;
      break;

    case 'concrete_plant':
      art = `${isoPlinth(PALETTE.muted)}
      <!-- Twin tall cement silos -->
      <rect x="14" y="14" width="9" height="31" rx="2" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="25" y="16" width="9" height="30" rx="2" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M14 21h20" stroke="${PALETTE.brass}" stroke-width="1.6"/>
      <!-- Rotary kiln drum -->
      <polygon points="34,37 51,31 53,37 36,43" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <circle cx="51" cy="34" r="2.5" fill="${PALETTE.vermilion}"/>`;
      break;

    case 'prefab_factory':
      art = `${isoPlinth(PALETTE.cream)}
      <!-- Casting hall -->
      <polygon points="13,38 30,45 30,27 13,20" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="30,45 44,38 44,20 30,27" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Yellow-brass gantry crane -->
      <path d="M16 44V20h32v22" fill="none" stroke="${PALETTE.brass}" stroke-width="2"/>
      <!-- Stacked precast wall panels -->
      <rect x="22" y="34" width="5" height="12" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="29" y="36" width="5" height="12" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'vehicle_factory':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Sawtooth assembly bays -->
      <polygon points="12,42 36,51 36,31 12,22" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="12,22 20,16 26,22 33,16 39,22 36,31 12,22" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <!-- Parked bus/lorry chassis -->
      <rect x="33" y="36" width="16" height="8" rx="1.5" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <circle cx="37" cy="45" r="2.2" fill="${PALETTE.deep}"/>
      <circle cx="45" cy="45" r="2.2" fill="${PALETTE.deep}"/>`;
      break;

    case 'consumer_goods_factory':
      art = `${isoPlinth(PALETTE.vermilionDark)}
      <!-- Industrial brick/steel hall -->
      <polygon points="14,42 32,50 32,28 14,20" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="32,50 46,43 46,21 32,28" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="13,20 32,12 47,21 32,28" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Loading bay & crate -->
      <rect x="36" y="39" width="8" height="6" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="42" y="12" width="4" height="12" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.8"/>`;
      break;

    case 'electronics_fab':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Cleanroom facility -->
      <polygon points="13,43 32,52 32,30 13,21" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="32,52 50,43 50,21 32,30" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="12,21 32,12 51,21 32,30" fill="${PALETTE.stoneLight}" stroke="${PALETTE.signalGreen}" stroke-width="1"/>
      <!-- Rooftop HVAC & telemetry dish -->
      <rect x="19" y="16" width="9" height="5" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M40 18v-7" stroke="${PALETTE.cream}" stroke-width="1.4"/>
      <path d="M36 10a5 5 0 0 1 8 0" fill="none" stroke="${PALETTE.signalGreen}" stroke-width="1.6"/>`;
      break;


    case 'water_well':
      art = `${isoPlinth(PALETTE.slateBlue)}
      <!-- Stone well curb & dark water basin -->
      <path d="M21 43v-9a11 5.5 0 0 0 22 0v9a11 5.5 0 0 1-22 0Z" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <ellipse cx="32" cy="34" rx="11" ry="5.5" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <ellipse cx="32" cy="34" rx="7.8" ry="3.6" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M28 34.5q4-1.4 8 0" fill="none" stroke="${PALETTE.cream}" stroke-width="0.9" opacity="0.75"/>
      <!-- Timber posts, windlass & pitched canopy -->
      <path d="M23 34V18M41 34V18" stroke="${PALETTE.timberLight}" stroke-width="2" stroke-linecap="round"/>
      <line x1="22" y1="24" x2="43" y2="24" stroke="${PALETTE.brass}" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="32" y1="24" x2="32" y2="32" stroke="${PALETTE.cream}" stroke-width="1"/>
      <rect x="29.5" y="29" width="5" height="4.5" rx="0.7" fill="${PALETTE.timber}" stroke="${PALETTE.brass}" stroke-width="0.7"/>
      <polygon points="18,20 32,11 46,20 32,24" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.9"/>`;
      break;

    case 'village_market':
      art = `${isoPlinth(PALETTE.ochre)}
      <!-- Rear produce stall & striped awning -->
      <polygon points="16,37 30,44 30,33 16,26" fill="${PALETTE.timber}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="14,26 30,34 38,29 22,21" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M18 24l14 7M22 22l14 7" stroke="${PALETTE.cream}" stroke-width="1.6"/>
      <!-- Front goods stall & brass awning -->
      <polygon points="31,45 48,37 48,27 31,35" fill="${PALETTE.timberLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="29,34 49,25 41,20 22,29" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M27 27l14 6M33 24l13 5.5" stroke="${PALETTE.cream}" stroke-width="1.4"/>
      <!-- Market crates & produce baskets -->
      <rect x="20" y="39" width="5" height="4.5" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <circle cx="22.5" cy="38.5" r="2" fill="${PALETTE.signalGreen}"/>
      <rect x="35" y="40" width="6" height="4.5" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <circle cx="43.5" cy="40" r="2" fill="${PALETTE.vermilion}"/>`;
      break;

    case 'storage_yard':
      art = `${isoPlinth(PALETTE.brassDark)}
      <!-- Perimeter dispatch fence posts -->
      <path d="M12 41L32 31L52 41" fill="none" stroke="${PALETTE.stoneLight}" stroke-width="1.3" stroke-dasharray="3 2"/>
      <!-- Covered timber & corrugated lean-to shed -->
      <polygon points="15,39 28,45 28,33 15,27" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="28,45 38,40 38,28 28,33" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="13,27 28,34 40,28 25,21" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Stacked timber beams & brick/crate pallets -->
      <g stroke="${PALETTE.deep}" stroke-width="0.7">
        <rect x="37" y="37" width="11" height="4" rx="0.6" fill="${PALETTE.timberLight}"/>
        <rect x="39" y="33" width="9" height="4" rx="0.6" fill="${PALETTE.ochre}"/>
        <rect x="26" y="45" width="7" height="5" rx="0.6" fill="${PALETTE.vermilion}"/>
        <rect x="34" y="43" width="7" height="5" rx="0.6" fill="${PALETTE.cream}"/>
      </g>`;
      break;

    case 'water_pump_tower':
      art = `${isoPlinth(PALETTE.slateBlue)}
      <!-- Brick pump house at base -->
      <polygon points="15,43 26,48 26,38 15,33" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="26,48 34,44 34,34 26,38" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Steel trestle legs & cross-bracing -->
      <path d="M27 46L31 28M45 45L41 28M36 49V28M29 38h14M28 43l16-6" fill="none" stroke="${PALETTE.cream}" stroke-width="1.3" stroke-linejoin="round"/>
      <!-- Elevated riveted cylindrical water tank & conical roof -->
      <rect x="26" y="15" width="20" height="14" rx="2" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M26 20h20M26 25h20" stroke="${PALETTE.brass}" stroke-width="1.2"/>
      <polygon points="24,16 36,8 48,16" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <circle cx="36" cy="8" r="1.4" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'district_heating_plant':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Heavy brick boiler hall -->
      <polygon points="13,43 32,52 32,31 13,22" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,52 46,45 46,24 32,31" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="12,22 32,31 47,24 27,15" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <!-- Boiler furnace glow -->
      <rect x="18" y="34" width="8" height="9" rx="1" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="20" y="37" width="4" height="6" fill="${PALETTE.vermilion}"/>
      <!-- Banded chimney stack & steam puff -->
      <rect x="37" y="9" width="6.5" height="20" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M37 14h6.5M37 19h6.5" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      <circle cx="40.5" cy="6" r="2.6" fill="${PALETTE.cream}" opacity="0.55"/>
      <!-- Insulated steam distribution mains -->
      <path d="M46 37h7M46 41h6" stroke="${PALETTE.cream}" stroke-width="2" stroke-linecap="round"/>`;
      break;

    case 'fire_station':
      art = `${isoPlinth(PALETTE.vermilion)}
      <!-- Main brick firehouse hall -->
      <polygon points="13,43 33,52 33,31 13,22" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="33,52 49,44 49,25 33,31" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="12,22 33,31 50,25 29,16" fill="${PALETTE.stoneDark}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <!-- Twin arched apparatus bay doors -->
      <path d="M16 44v-8a3.5 3.5 0 0 1 7 0v8Z" fill="${PALETTE.deep}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <path d="M24.5 48v-8a3.5 3.5 0 0 1 7 0v8Z" fill="${PALETTE.deep}" stroke="${PALETTE.cream}" stroke-width="0.8"/>
      <rect x="17.5" y="40.5" width="4" height="2.2" fill="${PALETTE.brass}"/>
      <!-- Corner hose-drying & bell tower -->
      <rect x="36" y="10" width="9" height="20" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="34.5,10 40.5,5 46.5,10" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <circle cx="40.5" cy="14.5" r="2" fill="${PALETTE.brassLight}"/>`;
      break;

    case 'construction_office':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Dispatch & drafting site trailer -->
      <polygon points="13,43 30,51 30,36 13,28" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <polygon points="30,51 42,45 42,30 30,36" fill="${PALETTE.stoneDark}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <polygon points="12,28 30,36 43,30 25,22" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="17" y="34" width="8" height="5" rx="0.6" fill="${PALETTE.brassLight}"/>
      <!-- Lattice tower crane mast & boom -->
      <path d="M43 44V13M43 13l-18 6M43 13l9 3M39 22h8M39 30h8" fill="none" stroke="${PALETTE.brass}" stroke-width="1.6" stroke-linejoin="round"/>
      <line x1="28" y1="18" x2="28" y2="27" stroke="${PALETTE.cream}" stroke-width="1" stroke-dasharray="1.5 1"/>
      <rect x="49" y="15" width="4" height="3" fill="${PALETTE.vermilion}"/>`;
      break;

    case 'water_treatment_plant':
      art = `${isoPlinth(PALETTE.slateBlue)}
      <!-- Modernist filtration & pump house -->
      <polygon points="13,38 27,44 27,28 13,22" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="27,44 37,39 37,23 27,28" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="12,22 27,28 38,23 23,17" fill="${PALETTE.stoneDark}" stroke="${PALETTE.signalGreen}" stroke-width="0.9"/>
      <path d="M13 30l14 6l10-5" fill="none" stroke="${PALETTE.signalGreen}" stroke-width="1.8"/>
      <!-- Twin circular clarifier basins with brass scraper bridges -->
      <ellipse cx="43" cy="36" rx="9" ry="5" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="1.1"/>
      <line x1="35" y1="36" x2="51" y2="36" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      <ellipse cx="32" cy="46" rx="8.5" ry="4.5" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="1.1"/>
      <line x1="24.5" y1="46" x2="39.5" y2="46" stroke="${PALETTE.brass}" stroke-width="1.3"/>`;
      break;

    case 'municipal_hospital':
      art = `${isoPlinth(PALETTE.cream)}
      <!-- Multi-wing civic medical block -->
      <polygon points="12,43 32,53 32,26 12,16" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,53 52,43 52,16 32,26" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="11,16 32,26 53,16 32,7" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <!-- Facade window grid -->
      <g fill="${PALETTE.slateBlue}">
        <rect x="15" y="23" width="3.5" height="4"/><rect x="21" y="26" width="3.5" height="4"/>
        <rect x="15" y="31" width="3.5" height="4"/><rect x="21" y="34" width="3.5" height="4"/>
        <rect x="36" y="28" width="3.5" height="4"/><rect x="44" y="24" width="3.5" height="4"/>
        <rect x="36" y="36" width="3.5" height="4"/><rect x="44" y="32" width="3.5" height="4"/>
      </g>
      <!-- Prominent vermilion medical cross pavilion -->
      <rect x="27" y="10" width="10" height="10" rx="1.2" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M32 12v6M29 15h6" stroke="${PALETTE.vermilion}" stroke-width="2.4" stroke-linecap="square"/>`;
      break;

    case 'bauxite_mine':
      art = `${isoPlinth(PALETTE.terracotta)}
      <!-- Terraced reddish-ochre open-pit bauxite benches -->
      <polygon points="11,43 32,53 53,43 32,33" fill="#b86443" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="18,43 32,49.5 46,43 32,36.5" fill="${PALETTE.terracotta}" stroke="${PALETTE.ochre}" stroke-width="0.9"/>
      <polygon points="24,43 32,46.8 40,43 32,39.2" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <!-- Conveyor gantry & ore loading hopper -->
      <path d="M18 39L38 24" stroke="${PALETTE.cream}" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M24 35v7M32 29v9" stroke="${PALETTE.stoneMid}" stroke-width="1.5"/>
      <rect x="36" y="19" width="12" height="9" rx="1" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <circle cx="40" cy="23.5" r="2" fill="#b86443"/>
      <circle cx="44" cy="24.5" r="1.6" fill="${PALETTE.ochre}"/>`;
      break;

    case 'aluminum_smelter':
      art = `${isoPlinth(PALETTE.slateBlue)}
      <!-- Electrolytic potline hall with vented monitor roof -->
      <polygon points="11,43 35,53 35,34 11,24" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="35,53 50,45 50,26 35,34" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="10,24 35,34 51,26 26,16" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="17,22 33,28.5 43,23.5 27,17" fill="${PALETTE.cream}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <!-- Twin anode exhaust stacks -->
      <rect x="38" y="9" width="4.5" height="17" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <rect x="44" y="12" width="4.5" height="15" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M38 14h4.5M44 16h4.5" stroke="${PALETTE.cream}" stroke-width="1.2"/>
      <!-- Bright brushed silver-grey aluminum ingot stack -->
      <polygon points="15,45 19,42 26,44 22,47" fill="#cfd6dc" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <polygon points="16,42 20,39 27,41 23,44" fill="#eef2f5" stroke="${PALETTE.deep}" stroke-width="0.7"/>`;
      break;


    case 'bakery_food_factory':
      art = `${isoPlinth(PALETTE.ochre)}
      <!-- Brick steam bakery hall -->
      <polygon points="11,43 31,52 31,32 11,23" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="31,52 43,46 43,26 31,32" fill="${PALETTE.vermilionDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="10,23 26,15 44,26 31,32" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="0.9"/>
      <!-- Warm bakery oven glow & upper windows -->
      <rect x="15" y="34" width="5.5" height="6.5" rx="0.8" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.75"/>
      <rect x="23" y="37.5" width="5" height="6.5" rx="0.8" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.75"/>
      <rect x="15" y="27" width="4" height="3.5" fill="${PALETTE.cream}" opacity="0.85"/>
      <rect x="22" y="30" width="4" height="3.5" fill="${PALETTE.cream}" opacity="0.85"/>
      <!-- Brick steam chimney & puffs -->
      <rect x="16" y="10" width="5" height="14" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="0.85"/>
      <path d="M16 14h5" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      <circle cx="18.5" cy="7" r="2.2" fill="${PALETTE.cream}" opacity="0.55"/>
      <circle cx="22.5" cy="5.5" r="1.8" fill="${PALETTE.cream}" opacity="0.35"/>
      <!-- Cylindrical grain silo & intake chute -->
      <path d="M35 24l8-3" stroke="${PALETTE.brass}" stroke-width="1.6" stroke-linecap="round"/>
      <rect x="41" y="22" width="11" height="23" rx="2.5" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M41 29h11M41 36h11" stroke="${PALETTE.stoneLight}" stroke-width="0.9"/>
      <polygon points="39.5,23 46.5,14 53.5,23" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>`;
      break;

    case 'border_customs_house':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Inspection road lane across plinth -->
      <polygon points="15,47 37,36 49,42 27,53" fill="${PALETTE.stoneDark}" stroke="${PALETTE.stoneMid}" stroke-width="0.8"/>
      <path d="M22 49l18-9" stroke="${PALETTE.cream}" stroke-width="1" stroke-dasharray="3 2.5" opacity="0.75"/>
      <!-- Isometric customs gatehouse -->
      <polygon points="12,41 26,48 26,28 12,21" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="26,48 36,43 36,23 26,28" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="10,21 26,29 38,23 22,15" fill="${PALETTE.charcoal}" stroke="${PALETTE.brass}" stroke-width="1"/>
      <!-- Gatehouse inspection window & signal lamp -->
      <rect x="15" y="29" width="8" height="6" rx="0.6" fill="${PALETTE.slateBlue}" stroke="${PALETTE.deep}" stroke-width="0.75"/>
      <rect x="28.5" y="31" width="5" height="6" rx="0.6" fill="${PALETTE.brassLight}" stroke="${PALETTE.deep}" stroke-width="0.75"/>
      <line x1="22" y1="15" x2="22" y2="8" stroke="${PALETTE.cream}" stroke-width="1.2"/>
      <polygon points="22,8 30,10 22,12.5" fill="${PALETTE.vermilion}"/>
      <!-- Striped checkpoint barrier arm & pivot post -->
      <rect x="36" y="36" width="4.5" height="9" rx="0.8" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <circle cx="38.2" cy="34" r="2" fill="${PALETTE.signalGreen}" stroke="${PALETTE.deep}" stroke-width="0.7"/>
      <line x1="38" y1="39" x2="53" y2="31.5" stroke="${PALETTE.cream}" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="39" y1="38.5" x2="52" y2="32" stroke="${PALETTE.vermilion}" stroke-width="2.6" stroke-dasharray="3 3" stroke-linecap="butt"/>`;
      break;

    case 'fuel_station':
      art = `${isoPlinth(PALETTE.brass)}
      <!-- Forecourt apron & rear kiosk -->
      <polygon points="14,44 32,53 50,44 32,35" fill="${PALETTE.stoneDark}" stroke="${PALETTE.stoneMid}" stroke-width="0.8"/>
      <polygon points="36,37 46,42 46,31 36,26" fill="${PALETTE.elevated}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <polygon points="46,42 52,39 52,28 46,31" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="38.5" y="31.5" width="5" height="4" fill="${PALETTE.brassLight}"/>
      <!-- Canopy support columns -->
      <path d="M19 42V25M43 42V25" stroke="${PALETTE.cream}" stroke-width="2" stroke-linecap="round"/>
      <!-- Twin fuel pump dispensers -->
      <rect x="23" y="34" width="6.5" height="10.5" rx="1" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.85"/>
      <rect x="24.5" y="36" width="3.5" height="3" fill="${PALETTE.cream}"/>
      <path d="M29.5 38c1.5 0 1.5 4 0 4.5" fill="none" stroke="${PALETTE.brass}" stroke-width="1.1"/>
      <rect x="33.5" y="37" width="6.5" height="10.5" rx="1" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.85"/>
      <rect x="35" y="39" width="3.5" height="3" fill="${PALETTE.cream}"/>
      <path d="M40 41c1.5 0 1.5 4 0 4.5" fill="none" stroke="${PALETTE.brass}" stroke-width="1.1"/>
      <!-- Isometric canopy with amber trim -->
      <polygon points="11,24 31,34 51,24 31,14" fill="${PALETTE.elevated}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="11,24 31,34 31,37.5 11,27.5" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <polygon points="51,24 31,34 31,37.5 51,27.5" fill="${PALETTE.brassDark}" stroke="${PALETTE.deep}" stroke-width="0.8"/>
      <path d="M12 26.2l19 9.5l19-9.5" fill="none" stroke="${PALETTE.vermilion}" stroke-width="1.1"/>`;
      break;

    case 'chemical_plant':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Twin distillation towers -->
      <rect x="13" y="13" width="7.5" height="31" rx="3" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="23" y="18" width="7.5" height="28" rx="3" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M13 21h7.5M13 30h7.5M23 26h7.5M23 35h7.5" stroke="${PALETTE.signalGreen}" stroke-width="1.5"/>
      <path d="M16.8 13V9" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      <!-- Overhead manifold pipes -->
      <path d="M20.5 23h16v11M30.5 29h15v6" fill="none" stroke="${PALETTE.brass}" stroke-width="1.6" stroke-linejoin="round"/>
      <!-- Twin spherical pressure tanks on steel struts -->
      <path d="M34 45v5M42 45v5M44 41v5M52 41v5" stroke="${PALETTE.stoneMid}" stroke-width="1.3"/>
      <circle cx="48" cy="36" r="6.5" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M41.7 36h12.6" stroke="${PALETTE.signalGreen}" stroke-width="1.5"/>
      <circle cx="38" cy="42" r="7" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="0.95"/>
      <path d="M31.2 42h13.6" stroke="${PALETTE.brass}" stroke-width="1.6"/>
      <circle cx="38" cy="42" r="1.5" fill="${PALETTE.signalGreen}"/>`;
      break;

    case 'solar_wind_farm':
      art = `${isoPlinth(PALETTE.signalGreen)}
      <!-- Twin wind turbines (rear & right) -->
      <g>
        <path d="M26 39V17" stroke="${PALETTE.cream}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M26 17l-6-4M26 17l7-2M26 17l-1 7" stroke="${PALETTE.cream}" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="26" cy="17" r="1.8" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.6"/>
        <path d="M44 43V15" stroke="${PALETTE.cream}" stroke-width="2" stroke-linecap="round"/>
        <path d="M44 15l-7-4.5M44 15l8-2.5M44 15l-1 8" stroke="${PALETTE.cream}" stroke-width="1.6" stroke-linecap="round"/>
        <circle cx="44" cy="15" r="2" fill="${PALETTE.signalGreen}" stroke="${PALETTE.brass}" stroke-width="0.7"/>
      </g>
      <!-- Angled isometric solar panel arrays -->
      <path d="M18 44v3M25 47v3M32 45v3" stroke="${PALETTE.muted}" stroke-width="1.3"/>
      <polygon points="11,42 18,33 30,38 23,47" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <path d="M14.5 37.5l12 5M21 34.5l-6.5 9M25.5 36.2l-6.5 9" stroke="${PALETTE.brassLight}" stroke-width="0.7" opacity="0.85"/>
      <polygon points="25,45 32,36 44,41 37,50" fill="${PALETTE.slateBlue}" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <path d="M28.5 40.5l12 5M35 37.5l-6.5 9M39.5 39.2l-6.5 9" stroke="${PALETTE.brassLight}" stroke-width="0.7" opacity="0.85"/>
      <!-- Grid inverter box -->
      <rect x="46" y="40" width="6" height="5" rx="0.7" fill="${PALETTE.elevated}" stroke="${PALETTE.brass}" stroke-width="0.8"/>
      <circle cx="49" cy="42.5" r="1" fill="${PALETTE.signalGreen}"/>`;
      break;

    default:
      art = categoryFallbackArt(cat);
      break;
  }

  return `<svg class="ni-bldg-svg" data-building="${esc(id || cat)}" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" rx="8" fill="${PALETTE.charcoal}"/>${art}</svg>`;
}

function categoryFallbackArt(category) {
  switch (category) {
    case 'housing':
      return `${isoPlinth(PALETTE.ochre)}
      <polygon points="17,43 32,51 32,29 17,21" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,51 47,43 47,21 32,29" fill="${PALETTE.ochre}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="15,22 32,12 49,22 32,30" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <rect x="21" y="30" width="4" height="5" fill="${PALETTE.brassLight}"/>
      <rect x="37" y="32" width="4" height="5" fill="${PALETTE.deep}"/>`;

    case 'extraction':
      return `${isoPlinth(PALETTE.stoneLight)}
      <polygon points="15,43 32,52 49,43 32,34" fill="${PALETTE.stoneDark}" stroke="${PALETTE.muted}" stroke-width="1"/>
      <path d="M24 44L32 16L40 44M27 32h10" fill="none" stroke="${PALETTE.brass}" stroke-width="1.8"/>
      <circle cx="32" cy="17" r="3.5" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>`;

    case 'education':
      return `${isoPlinth(PALETTE.brass)}
      <polygon points="16,44 32,52 32,28 16,20" fill="${PALETTE.cream}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="32,52 48,44 48,20 32,28" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="14,21 32,11 50,21 32,29" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M21 26v18M27 29v18" stroke="${PALETTE.deep}" stroke-width="1.4"/>`;

    case 'research':
      return `${isoPlinth(PALETTE.signalGreen)}
      <path d="M18 45V30a14 13 0 0 1 28 0v15Z" fill="${PALETTE.elevated}" stroke="${PALETTE.cream}" stroke-width="1.1"/>
      <path d="M18 33h28" stroke="${PALETTE.signalGreen}" stroke-width="2"/>
      <circle cx="32" cy="25" r="4" fill="${PALETTE.brass}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <path d="M32 17v-6" stroke="${PALETTE.cream}" stroke-width="1.4"/>`;

    case 'utilities':
      return `${isoPlinth(PALETTE.brass)}
      <path d="M22 47L32 13L42 47M18 24h28M21 34h22" fill="none" stroke="${PALETTE.cream}" stroke-width="1.6" stroke-linejoin="round"/>
      <circle cx="18" cy="24" r="2" fill="${PALETTE.brass}"/>
      <circle cx="46" cy="24" r="2" fill="${PALETTE.brass}"/>
      <circle cx="32" cy="13" r="2.2" fill="${PALETTE.vermilion}"/>`;

    case 'industry':
    default:
      return `${isoPlinth(PALETTE.vermilion)}
      <polygon points="15,44 33,52 33,31 15,23" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="33,52 49,44 49,23 33,31" fill="${PALETTE.stoneDark}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <polygon points="15,23 24,17 33,26 42,19 49,23 33,31" fill="${PALETTE.vermilion}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="38" y="10" width="5.5" height="14" fill="${PALETTE.muted}" stroke="${PALETTE.deep}" stroke-width="0.9"/>`;
  }
}

/**
 * Geological survey SVG badge (24x24) for all 8 geological deposits (+ aliases).
 * @param {string} depositId
 * @returns {string} inline SVG markup
 */
export function getDepositIconSvg(depositId) {
  const norm = normalizeDepositId(depositId);
  let border = PALETTE.muted;
  let glyph = '';

  switch (norm) {
    case 'coal':
      border = PALETTE.stoneLight;
      glyph = `
      <polygon points="5,16.5 7.5,9 13,6.5 19,10 17.5,17 10,18.5" fill="#2d2925" stroke="${PALETTE.cream}" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M13 6.5L11.5 13L17.5 17M7.5 9l4 4l-6.5 3.5" fill="none" stroke="${PALETTE.muted}" stroke-width="0.9"/>`;
      break;

    case 'iron_ore':
      border = PALETTE.vermilion;
      glyph = `
      <polygon points="5,16 8,8 15,6.5 19.5,11 17,17.5 9,18" fill="${PALETTE.terracotta}" stroke="${PALETTE.deep}" stroke-width="1"/>
      <path d="M8.5 12.5l4-3l3.5 2.5" fill="none" stroke="${PALETTE.cream}" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M9.5 15.5l5-1.5" stroke="${PALETTE.brass}" stroke-width="1.3" stroke-linecap="round"/>`;
      break;

    case 'oil':
      border = PALETTE.brass;
      glyph = `
      <path d="M12 4.5C8.5 9.2 6.8 11.8 6.8 14.3a5.2 5.2 0 0 0 10.4 0c0-2.5-1.7-5.1-5.2-9.8Z" fill="${PALETTE.deep}" stroke="${PALETTE.brass}" stroke-width="1.3"/>
      <path d="M9.8 14.4a2.3 2.3 0 0 0 2.2 2.2" fill="none" stroke="${PALETTE.cream}" stroke-width="1.1" stroke-linecap="round"/>`;
      break;

    case 'stone':
      border = PALETTE.stoneLight;
      glyph = `
      <rect x="4.5" y="12.5" width="7.2" height="5.5" rx="0.8" fill="${PALETTE.stoneLight}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="12.3" y="12.5" width="7.2" height="5.5" rx="0.8" fill="${PALETTE.stoneMid}" stroke="${PALETTE.deep}" stroke-width="0.9"/>
      <rect x="8.4" y="6.5" width="7.2" height="5.5" rx="0.8" fill="${PALETTE.cream}" fill-opacity="0.85" stroke="${PALETTE.deep}" stroke-width="0.9"/>`;
      break;

    case 'timber':
      border = PALETTE.signalGreen;
      glyph = `
      <polygon points="12,4.5 6.5,13 17.5,13" fill="${PALETTE.signalGreen}" stroke="${PALETTE.deep}" stroke-width="0.9" stroke-linejoin="round"/>
      <polygon points="12,8 7.5,15.5 16.5,15.5" fill="${PALETTE.signalGreenDark}" stroke="${PALETTE.deep}" stroke-width="0.9" stroke-linejoin="round"/>
      <rect x="10.6" y="15.5" width="2.8" height="4" fill="${PALETTE.timberLight}"/>`;
      break;

    case 'clay':
      border = PALETTE.terracotta;
      glyph = `
      <path d="M4.5 15.5Q8.5 13.5 12 15.5T19.5 15.5V18H4.5Z" fill="${PALETTE.vermilionDark}"/>
      <path d="M4.5 11.8Q8.5 9.8 12 11.8T19.5 11.8V14.5H4.5Z" fill="${PALETTE.terracotta}"/>
      <path d="M4.5 8.2Q8.5 6.2 12 8.2T19.5 8.2V10.8H4.5Z" fill="${PALETTE.ochre}"/>`;
      break;

    case 'copper_ore':
      border = PALETTE.brass;
      glyph = `
      <polygon points="5.5,16 8,7.5 15.5,7 18.8,12 16,17.8 8.5,17.8" fill="${PALETTE.brassDark}" stroke="${PALETTE.brassLight}" stroke-width="1"/>
      <path d="M8.5 11.5l3.5-2l3 3.5l-2.5 2.5" fill="none" stroke="${PALETTE.signalGreen}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;

    case 'uranium':
      border = PALETTE.mineralOlive;
      glyph = `
      <circle cx="12" cy="12" r="2" fill="${PALETTE.brass}"/>
      <path d="M12 10L9.2 5.4a6.8 6.8 0 0 1 5.6 0Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.6"/>
      <path d="M10.3 13L5.4 13a6.8 6.8 0 0 0 2.8 4.8Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.6"/>
      <path d="M13.7 13L18.6 13a6.8 6.8 0 0 1-2.8 4.8Z" fill="${PALETTE.mineralOlive}" stroke="${PALETTE.brassLight}" stroke-width="0.6"/>`;
      break;

    case 'fertile':
      border = PALETTE.ochre;
      glyph = `
      <path d="M12 18V7M12 11l-3.5-2.5M12 13.5l3.5-2.5M12 8.5l-2.5-2" fill="none" stroke="${PALETTE.brass}" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M6 18.5h12" stroke="${PALETTE.signalGreen}" stroke-width="1.4" stroke-linecap="round"/>`;
      break;

    case 'bauxite':
      border = PALETTE.terracotta;
      glyph = `
      <polygon points="6,16.5 9,7.5 16,8 18.5,15.5 12,18.2" fill="#b86443" stroke="${PALETTE.cream}" stroke-width="0.9"/>
      <circle cx="11" cy="12" r="1.4" fill="${PALETTE.cream}"/>
      <circle cx="14.5" cy="13.5" r="1.2" fill="${PALETTE.brassLight}"/>`;
      break;

    default:
      glyph = `
      <polygon points="12,5 18.5,12 12,19 5.5,12" fill="${PALETTE.stoneDark}" stroke="${PALETTE.brass}" stroke-width="1.2"/>
      <circle cx="12" cy="12" r="2" fill="${PALETTE.cream}"/>`;
      break;
  }

  return `<svg class="ni-deposit-svg" data-deposit="${esc(norm || String(depositId || 'unknown'))}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="22" height="22" rx="5" fill="${PALETTE.charcoal}" stroke="${border}" stroke-width="1.2"/>${glyph}</svg>`;
}

/**
 * Horizontal 6-node era progression strip (420x44).
 * Completed eras render in signal green (#2e9b63), current era in timetable brass (#e0a12b),
 * and locked future eras in muted charcoal/drafting lines.
 *
 * @param {string} currentEraId
 * @param {string[]} [unlockedEraIds=[]]
 * @returns {string} inline SVG markup
 */
export function getEraProgressionStripSvg(currentEraId, unlockedEraIds = []) {
  const currentNorm = normalizeEraId(currentEraId) || 'stone';
  const unlockedSet = new Set();
  if (Array.isArray(unlockedEraIds)) {
    for (let i = 0; i < unlockedEraIds.length; i++) {
      const n = normalizeEraId(unlockedEraIds[i]);
      if (n) unlockedSet.add(n);
    }
  }

  const startX = 35;
  const stepX = 70;
  const cy = 17;

  // Connector tracks between adjacent nodes
  let tracks = '';
  for (let i = 0; i < ERA_ORDER.length - 1; i++) {
    const x1 = startX + i * stepX + 10;
    const x2 = startX + (i + 1) * stepX - 10;
    const leftId = ERA_ORDER[i].id;
    const rightId = ERA_ORDER[i + 1].id;
    const leftUnlocked = unlockedSet.has(leftId) || leftId === currentNorm;
    const rightUnlocked = unlockedSet.has(rightId) || rightId === currentNorm;

    let stroke = PALETTE.stoneMid;
    let dash = ' stroke-dasharray="3 3"';
    if (unlockedSet.has(leftId) && (unlockedSet.has(rightId) || rightId === currentNorm)) {
      stroke = PALETTE.signalGreen;
      dash = '';
    } else if (leftUnlocked && rightUnlocked) {
      stroke = PALETTE.brass;
      dash = '';
    }

    tracks += `<line x1="${x1}" y1="${cy}" x2="${x2}" y2="${cy}" stroke="${stroke}" stroke-width="2"${dash}/>`;
  }

  // 6 era nodes
  let nodes = '';
  for (let i = 0; i < ERA_ORDER.length; i++) {
    const era = ERA_ORDER[i];
    const cx = startX + i * stepX;
    const isCurrent = era.id === currentNorm;
    const isCompleted = !isCurrent && unlockedSet.has(era.id);
    const state = isCurrent ? 'current' : isCompleted ? 'completed' : 'locked';

    let fill = PALETTE.elevated;
    let stroke = PALETTE.stoneMid;
    let textFill = PALETTE.muted;
    let glyph = `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="8" font-weight="700" fill="${PALETTE.muted}">${era.numeral}</text>`;
    let ring = '';

    if (isCurrent) {
      fill = PALETTE.brass;
      stroke = PALETTE.cream;
      textFill = PALETTE.brass;
      ring = `<circle cx="${cx}" cy="${cy}" r="11.5" fill="none" stroke="${PALETTE.brass}" stroke-width="1.2" opacity="0.75"/>`;
      glyph = `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="8" font-weight="700" fill="${PALETTE.deep}">${era.numeral}</text>`;
    } else if (isCompleted) {
      fill = PALETTE.signalGreen;
      stroke = PALETTE.cream;
      textFill = PALETTE.cream;
      glyph = `<path d="M${cx - 3.5} ${cy}l2.3 2.4l4.7-4.8" fill="none" stroke="${PALETTE.deep}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    nodes += `<g data-era="${era.id}" data-state="${state}">${ring}<circle cx="${cx}" cy="${cy}" r="8.5" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>${glyph}<text x="${cx}" y="38" text-anchor="middle" font-family="ui-monospace,monospace" font-size="7" font-weight="700" letter-spacing="0.4" fill="${textFill}">${era.label}</text></g>`;
  }

  return `<svg class="ni-era-strip-svg" viewBox="0 0 420 44" width="420" height="44" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="420" height="44" rx="6" fill="${PALETTE.charcoal}" stroke="${PALETTE.stoneDark}" stroke-width="1"/>${tracks}${nodes}</svg>`;
}
