// C2b gear: weapons, offhand shields and back pieces for the six hero sets.
// Contract: gear(id, prefix) -> {defs, weapon, offhand, back, fx} (SVG strings, no <defs> wrapper).
// Frames: weapon grip at local (0,0), tip up (-y). Offhand centred (0,0), screen right.
// Back: local origin = torso neck (global 0,110). FX sit in the weapon grip frame, mounted at contact only.
// Every id, gradient and mask is prefixed with the instance prefix. Ink #322737, cel-shaded.
const INK = '#322737';
const SW = (w) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const u = (p, n) => `url(#${p}-${n})`;
const P = (d, fill, w = 1.6, extra = '') => `<path d="${d}" fill="${fill}" ${SW(w)}${extra ? ' ' + extra : ''}/>`;
const C = (x, y, r, fill, w = 1.3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${SW(w)}/>`;
const R = (x, y, w, h, rx, fill, sw = 1.6) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${SW(sw)}/>`;
const L = (d, c, w, o = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round"/>`;
const HI = (d, w = 1.1, o = 0.75) => L(d, '#ffffff', w, o);
const SHADE = (d, o = 0.28) => `<path d="${d}" fill="${INK}" fill-opacity="${o}"/>`;
const stopsOf = (stops) => stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('');
const LIN = (id, x1, y1, x2, y2, stops) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stopsOf(stops)}</linearGradient>`;
const RAD = (id, cx, cy, r, stops) =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${stopsOf(stops)}</radialGradient>`;
const OBB = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stopsOf(stops)}</linearGradient>`;

// Shared gradients for one instance (all prefixed). Unused ones are harmless.
function defsFor(p) {
  return [
    LIN(`${p}-steel`, -10, 0, 10, 0, [[0, '#f6f9fd'], [0.38, '#b8c3d2'], [0.62, '#6c798c'], [1, '#2b3442']]),
    LIN(`${p}-gold`, -32, 0, 32, 0, [[0, '#fff3b8'], [0.5, '#e2ac3c'], [1, '#86551a']]),
    LIN(`${p}-brass`, -8, 0, 8, 0, [[0, '#fff0b5'], [0.5, '#c99a3c'], [1, '#6e4a16']]),
    LIN(`${p}-copper`, -9, 0, 9, 0, [[0, '#ffc49a'], [0.42, '#cc7342'], [1, '#64301a']]),
    LIN(`${p}-gunmetal`, -46, 0, 46, 0, [[0, '#9aa4b3'], [0.5, '#4d5664'], [1, '#222832']]),
    LIN(`${p}-charcoal`, -12, 0, 12, 0, [[0, '#6a717e'], [0.5, '#2f343d'], [1, '#15181e']]),
    LIN(`${p}-mint`, -4, 0, 4, 0, [[0, '#d2fff0'], [0.5, '#4fe0b0'], [1, '#17806a']]),
    LIN(`${p}-leather`, -20, 0, 20, 0, [[0, '#b27a44'], [0.5, '#7a4a28'], [1, '#432615']]),
    LIN(`${p}-wood`, -6, 0, 6, 0, [[0, '#ecc98f'], [0.5, '#b98550'], [1, '#6a4120']]),
    LIN(`${p}-flint`, -14, -14, 14, 14, [[0, '#eef4fa'], [0.45, '#8f9aa8'], [0.8, '#4a5365'], [1, '#262c38']]),
    LIN(`${p}-rawhide`, -12, 0, 12, 0, [[0, '#f3dba8'], [0.6, '#c79c60'], [1, '#7d5530']]),
    LIN(`${p}-bronze`, 0, -55, 0, 55, [[0, '#f7d68c'], [0.5, '#c9873e'], [1, '#6d3f1c']]),
    RAD(`${p}-bronzefield`, -10, -14, 60, [[0, '#ffeeb0'], [0.55, '#d59a46'], [1, '#7b4a1f']]),
    LIN(`${p}-cloakB`, 0, -10, 0, 140, [[0, '#4f7cf0'], [0.55, '#2448c8'], [1, '#101f63']]),
    LIN(`${p}-cloakBronze`, 0, -10, 0, 140, [[0, '#d69a50'], [0.6, '#9a6330'], [1, '#4f2c14']]),
    LIN(`${p}-field`, 0, -75, 0, 75, [[0, '#4a7ee0'], [1, '#17348e']]),
    LIN(`${p}-rim`, -51, 0, 51, 0, [[0, '#f4f8fd'], [0.5, '#8f9bad'], [1, '#e6edf6']]),
    LIN(`${p}-lion`, -40, -50, 30, 50, [[0, '#fff3b6'], [0.5, '#e6b043'], [1, '#8a5514']]),
    LIN(`${p}-mane`, 0, -55, 0, -15, [[0, '#c98b2c'], [1, '#7c4a10']]),
    LIN(`${p}-pack`, -46, 0, 46, 0, [[0, '#6a7382'], [0.5, '#3b424e'], [1, '#1d2129']]),
    RAD(`${p}-glow`, 0, 0, 12, [[0, '#ffffff', 1], [0.4, '#6ff3ff', 0.75], [1, '#6ff3ff', 0]]),
    RAD(`${p}-steam`, 0, 0, 10, [[0, '#ffffff', 0.9], [1, '#ffffff', 0]]),
    OBB(`${p}-feather`, [[0, '#f0ffff', 0.9], [0.45, '#5fe9ff', 0.55], [1, '#1aa3d6', 0.75]]),
    OBB(`${p}-featherB`, [[0, '#d8fbff', 0.6], [1, '#2bc7ea', 0.35]]),
    `<mask id="${p}-slot" maskUnits="userSpaceOnUse" x="-40" y="-200" width="80" height="240"><rect x="-40" y="-200" width="80" height="240" fill="#fff"/><rect x="-8" y="-200" width="16" height="54" fill="#000"/></mask>`,
  ].join('');
}

// ---- spear (stone flint / bronze golden) -----------------------------------
function spear(p, kind) {
  const shaft = R(-4.5, -196, 9, 316, 4.5, u(p, 'wood'));
  const grain = [
    'M-1.5,-180 Q-2.5,-120 -1,-60 T-1.5,40 T-1,110',
    'M1.5,-150 Q2.8,-90 1.6,-30 T1.8,70',
    'M-3,-100 Q-3.6,-40 -2.6,10 T-2.8,90',
  ].map((d) => L(d, '#5c3a1b', 0.9, 0.55)).join('');
  const weathered = L('M-2.6,-170 l1.2,-3 M2.2,-60 l1.2,-2.5 M-2.4,30 l1.1,-3 M2.4,88 l1,-2.4', '#fff3d6', 1.1, 0.6);
  const butt = kind === 'stone'
    ? P('M-5,112 L5,112 L5,122 Q0,128 -5,122 Z', u(p, 'flint'), 1.3)
    : P('M-6,110 L6,110 L6,120 Q0,126 -6,120 Z', u(p, 'brass'), 1.3);
  const grip = R(-6, -14, 12, 30, 4, u(p, 'rawhide'), 1.3) +
    L('M-6,-10 L6,-5 M-6,-3 L6,2 M-6,4 L6,9', '#5c3a1b', 1, 0.7);
  const tip = kind === 'stone'
    ? P('M0,-232 Q13,-214 10,-196 Q6,-190 0,-188 Q-6,-190 -10,-196 Q-13,-214 0,-232 Z', u(p, 'flint'), 1.6) +
      L('M-9,-200 L-4,-206 M9,-200 L4,-206 M-7,-212 L-2,-218', '#ffffff', 0.8, 0.8) +
      P('M-7,-194 L7,-194 L7,-186 L-7,-186 Z', u(p, 'rawhide'), 1.2) +
      L('M-6,-174 L6,-168 M-6,-168 L6,-174', '#fff1d6', 1.1, 0.9)
    : P('M0,-232 Q15,-212 11,-194 Q6,-188 0,-186 Q-6,-188 -11,-194 Q-15,-212 0,-232 Z', u(p, 'brass'), 1.6) +
      L('M0,-226 L0,-190 M-5,-218 Q-6,-204 -2,-194 M5,-218 Q6,-204 2,-194', '#fff6cc', 0.8, 0.75) +
      R(-7, -182, 14, 6, 2, u(p, 'brass'), 1.1) + R(-6.5, -172, 13, 5, 2, u(p, 'bronze'), 1.1);
  return shaft + grain + weathered + tip + butt + grip;
}

function stoneGear(p) {
  const weapon = spear(p, 'stone');
  const fx = `<ellipse cx="0" cy="-232" rx="13" ry="5" fill="url(#${p}-steam)" opacity="0.7"/>` +
    C(-10, -236, 1.6, '#f5e4b8', 0.6) + C(9, -238, 1.3, '#f5e4b8', 0.6);
  // Leather quiver with arrows, behind the right shoulder
  const arrows = [[-5, -88], [2, -94], [7, -84]].map(([x, y], i) =>
    L(`M${x},${y} L${x - 1},${-40 + i * 3}`, '#8a8f99', 1.2) +
    P(`M${x - 1},${-40 + i * 3} l-3,-10 l4,2 Z`, '#c9d1dc', 0.6)).join('');
  const back =
    `<g transform="translate(28,12) rotate(12)">` + arrows +
    R(-11, -40, 22, 102, 9, u(p, 'leather')) +
    L('M-6,-30 L-6,50 M6,-30 L6,50', '#2a1709', 0.9, 0.7) +
    P('M-11,-6 Q0,-12 11,-6 L11,4 Q0,-2 -11,4 Z', u(p, 'rawhide'), 1.2) +
    P('M-11,40 Q0,46 11,40 L11,52 Q0,58 -11,52 Z', u(p, 'rawhide'), 1.2) +
    `</g>`;
  return { weapon, offhand: '', back, fx };
}

function bronzeGear(p) {
  const weapon = spear(p, 'bronze');
  const fx = `<path d="M0,-244 L2.2,-233 L13,-231 L2.2,-229 L0,-218 L-2.2,-229 L-13,-231 L-2.2,-233 Z" fill="#fff6c8" opacity="0.9" stroke="#c9873e" stroke-width="0.8"/>`;
  // Round bronze shield, dia 110 (r 55): embossed sunburst, rivets, central boss
  const rivets = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30) * Math.PI / 180;
    return C((Math.cos(a) * 49).toFixed(1), (Math.sin(a) * 49).toFixed(1), 2.6, u(p, 'brass'), 0.9);
  }).join('');
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * 45) * Math.PI / 180;
    return L(`M${(Math.cos(a) * 16).toFixed(1)},${(Math.sin(a) * 16).toFixed(1)} L${(Math.cos(a) * 33).toFixed(1)},${(Math.sin(a) * 33).toFixed(1)}`, '#8a5426', 2.2, 0.55);
  }).join('');
  const offhand =
    C(0, 0, 55, u(p, 'bronze'), 2.4) +
    C(0, 0, 49, `url(#${p}-bronzefield)`, 1.2) +
    `<circle cx="0" cy="0" r="41" fill="none" stroke="#8a5426" stroke-width="2.4" opacity="0.7"/>` +
    `<circle cx="0" cy="0" r="37" fill="none" stroke="#fff1b8" stroke-width="1.1" opacity="0.55"/>` +
    rays + rivets +
    `<path d="M-31,-22 Q-20,-44 4,-48" fill="none" stroke="#ffffff" stroke-width="3" stroke-opacity="0.55" stroke-linecap="round"/>` +
    C(0, 0, 13, u(p, 'gold'), 1.8) +
    `<path d="M-6,-6 Q-2,-12 5,-10" fill="none" stroke="#fff" stroke-width="2" stroke-opacity="0.7" stroke-linecap="round"/>`;
  // Bronze cape with tattered hem
  const back =
    P('M-36,-6 Q0,-16 36,-6 Q46,40 48,118 L34,108 L24,132 L12,112 L0,138 L-12,112 L-24,132 L-34,108 L-48,118 Q-46,40 -36,-6 Z', u(p, 'cloakBronze'), 2.2) +
    L('M-22,4 Q-28,60 -26,118 M0,8 L0,120 M22,4 Q28,60 26,118', '#4f2c14', 1.2, 0.45) +
    L('M-32,6 Q-40,50 -40,100', '#ffd49a', 1.4, 0.45);
  return { weapon, offhand, back, fx };
}

function medievalGear(p) {
  // Longsword: tip -170, butt +30. Fuller, swept gold guard with end nodules, pommel.
  const blade = P('M-9,-8 L-9,-128 Q-9,-150 0,-170 Q9,-150 9,-128 L9,-8 Z', u(p, 'steel'), 1.6) +
    L('M0,-14 L0,-138', '#2b3442', 1.6, 0.55) +
    L('M-4,-20 L-4,-126 M4,-20 L4,-126', '#ffffff', 0.9, 0.5) +
    L('M-6,-22 Q-7,-80 -5,-138', '#ffffff', 1.2, 0.8);
  const guard = P('M-31,0 Q-20,-7 -6,-5 L6,-5 Q20,-7 31,0 Q20,6 6,5 L-6,5 Q-20,6 -31,0 Z', u(p, 'gold'), 1.6) +
    C(-31, 0, 4.6, u(p, 'brass'), 1.2) + C(31, 0, 4.6, u(p, 'brass'), 1.2) +
    HI('M-16,-3 L16,-3', 1, 0.8);
  const grip = R(-4.5, 4, 9, 18, 3, u(p, 'leather'), 1.4) +
    L('M-4.5,8 L4.5,11 M-4.5,13 L4.5,16 M-4.5,18 L4.5,21', '#2b1a0c', 1, 0.6);
  const pommel = C(0, 25, 6, u(p, 'gold'), 1.4) + C(0, 25, 2, '#fff3b8', 0.9);
  const weapon = blade + guard + grip + pommel;
  const fx = `<path d="M0,-180 L2,-172 L11,-170 L2,-168 L0,-160 L-2,-168 L-11,-170 L-2,-172 Z" fill="#fff9d8" opacity="0.85"/>`;

  // Kite shield 103x150: blue field, gold rampant lion (head left, crown), steel bevel rim
  const K = 'M-51,-74 Q0,-66 51,-74 L51,8 Q49,46 0,75 Q-49,46 -51,8 Z';
  const ls = (d, w) => L(d, `url(#${p}-lion)`, w);
  const TAIL = 'M16,8 C32,12 40,2 36,-8 C33,-16 24,-16 25,-8 C26,-2 31,-3 32,-6';
  const HIND = 'M8,18 C14,30 16,40 14,50 L26,52';
  const FORE = 'M-8,-6 C-2,-20 4,-30 10,-44';
  const LOW = 'M-12,2 C-20,8 -26,14 -26,22';
  const lion =
    L(TAIL, '#2a1a0a', 8) + ls(TAIL, 4.6) +                                 // curled tail
    L(HIND, '#2a1a0a', 10) + ls(HIND, 6.4) +                                // hind leg
    L(FORE, '#2a1a0a', 9.5) + ls(FORE, 6.4) +                               // raised foreleg
    L(LOW, '#2a1a0a', 8) + ls(LOW, 5.2) +                                   // low foreleg
    P('M6,-50 Q12,-56 18,-50 Q18,-42 12,-40 Q6,-42 6,-50 Z', u(p, 'lion'), 1.3) +  // raised paw
    P('M-30,20 Q-26,26 -20,24 Q-22,18 -30,20 Z', u(p, 'lion'), 1.1) +        // low paw
    L('M14,-52 l2,-5 M18,-50 l3,-3', INK, 1.1) +                             // claws
    P('M-16,-14 C-6,-22 14,-18 20,-4 C26,8 22,22 16,30 L-4,30 C-12,20 -16,4 -16,-14 Z', u(p, 'lion'), 1.6) + // body
    SHADE('M-4,-4 C4,4 10,14 6,28 L-4,28 C0,16 -2,4 -4,-4 Z', 0.18) +
    P('M-18,-34 Q-22,-50 -8,-52 Q-4,-62 8,-54 Q16,-50 14,-40 Q20,-34 12,-26 Q2,-16 -12,-18 Q-18,-22 -18,-34 Z', u(p, 'mane'), 1.4) +
    P('M-16,-40 C-24,-46 -34,-42 -38,-34 L-45,-28 C-42,-24 -39,-23 -36,-22 C-30,-16 -22,-14 -16,-14 Z', u(p, 'lion'), 1.5) + // head
    P('M-22,-44 L-18,-55 L-13,-46 Z', u(p, 'lion'), 1.2) +                    // ear
    P('M-30,-47 L-30,-58 L-26,-52 L-22,-61 L-18,-52 L-14,-58 L-14,-47 Z', u(p, 'gold'), 1.4) + // crown
    C(-22, -51, 1.7, '#3b78ff', 0.8) + C(-30, -54, 1.3, '#ff5f7a', 0.6) + C(-14, -54, 1.3, '#3b78ff', 0.6) +
    C(-28, -33, 1.6, INK, 0.6) + C(-44, -28, 1.6, INK, 0.6) +
    L('M-38,-22 Q-34,-24 -30,-23', INK, 1, 0.8) +
    HI('M-32,-40 Q-26,-42 -18,-40', 1, 0.7);
  const studs = [[-38, -58], [38, -58], [-40, -18], [40, -18], [-30, 36], [30, 36], [0, 58]]
    .map(([x, y]) => C(x, y, 2.8, u(p, 'gold'), 1) + C(x - 0.8, y - 0.8, 0.8, '#fff8dc', 0)).join('');
  const shield =
    P(K, u(p, 'field'), 2.4) +
    `<path d="${K}" fill="none" stroke="${INK}" stroke-width="10.5" stroke-linejoin="round" opacity="0.9"/>` +
    `<path d="${K}" fill="none" stroke="url(#${p}-rim)" stroke-width="8" stroke-linejoin="round"/>` +
    `<path d="${K}" fill="none" stroke="#ffffff" stroke-width="1" stroke-opacity="0.85" transform="translate(-0.4,-0.5)"/>` +
    `<path d="M-43,-62 Q0,-54 43,-62 L43,8 Q41,36 0,64 Q-41,36 -43,8 Z" fill="none" stroke="#1e2c4f" stroke-width="1.1" stroke-opacity="0.65"/>` +
    studs +
    `<g transform="translate(0,-1) scale(1.02)">${lion}</g>`;

  // Royal blue flowing cape behind the shoulders
  const back = P('M-36,-4 Q0,-14 36,-4 C46,30 62,70 52,134 Q32,146 16,128 Q0,140 -16,128 Q-32,146 -52,134 C-62,70 -46,30 -36,-4 Z', u(p, 'cloakB'), 2.2) +
    L('M-22,2 C-26,50 -18,92 -24,128 M4,4 C2,50 8,96 0,132 M26,2 C30,50 34,92 40,128', '#0f1d55', 1.3, 0.55) +
    L('M-30,6 C-36,50 -40,90 -36,126', '#9fc0ff', 1.4, 0.45);
  return { weapon, offhand: shield, back, fx };
}

// ---- Steam wrench: tip -172, butt +42, adjustable open jaw & pivot screw ---
function wrench(p) {
  const handle = R(-7, -124, 14, 166, 7, u(p, 'copper'), 2.1) +
    R(-9, -104, 18, 6, 2, u(p, 'brass'), 1.1) + R(-9, 26, 18, 7, 2, u(p, 'brass'), 1.1) +
    L('M-4,-80 L-4,18 M3,-70 L3,8', '#fff2d6', 1.2, 0.45);
  const head = `<g mask="url(#${p}-slot)">` +
    `<circle cx="0" cy="-147" r="25" fill="url(#${p}-copper)" ${SW(2.1)}/>` +
    `<circle cx="0" cy="-147" r="17" fill="none" stroke="#fff0c8" stroke-width="1.2" stroke-opacity="0.5"/>` +
    `</g>` +
    R(-16, -152, 6, 14, 2, u(p, 'brass'), 1.2) +   // fixed jaw trim
    R(10, -152, 6, 14, 2, u(p, 'brass'), 1.2) +    // adjustable jaw trim
    C(0, -140, 5.4, u(p, 'brass'), 1.2) + L('M-3,-140 L3,-140', INK, 1.2) + // pivot screw
    L('M-18,-160 Q0,-180 18,-160', '#fff1c8', 1, 0.6);
  return handle + head;
}

function steamGear(p) {
  const weapon = wrench(p);
  const fx = `<circle cx="-5" cy="-180" r="4.5" fill="url(#${p}-steam)"/>` +
    `<circle cx="5" cy="-186" r="5.5" fill="url(#${p}-steam)"/>` +
    `<circle cx="0" cy="-176" r="3" fill="url(#${p}-steam)"/>`;
  // Boiler backpack: two copper cylinders, brass pipe, gauges
  const pack =
    R(-46, -6, 92, 98, 14, u(p, 'pack')) +
    R(-36, -2, 26, 86, 13, u(p, 'copper'), 1.8) + R(10, -2, 26, 86, 13, u(p, 'copper'), 1.8) +
    [6, 20, 34, 48, 62, 76].map((y) => L(`M-36,${y} q13,4 26,0 M10,${y} q13,4 26,0`, '#6a3418', 1.1, 0.6)).join('') +
    C(-23, 0, 5, u(p, 'brass'), 1.2) + C(23, 0, 5, u(p, 'brass'), 1.2) +
    C(-23, 80, 4, u(p, 'brass'), 1.1) + C(23, 80, 4, u(p, 'brass'), 1.1) +
    `<path d="M-30,-4 Q0,-18 30,-4" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M-30,-4 Q0,-18 30,-4" fill="none" stroke="url(#${p}-brass)" stroke-width="3"/>` +
    R(-50, 40, 10, 40, 4, u(p, 'gunmetal'), 1.6) + R(40, 40, 10, 40, 4, u(p, 'gunmetal'), 1.6) +
    HI('M-42,-2 L-42,84', 1.2, 0.5);
  // Second open wrench rising behind the right shoulder, tip near eye level
  const back = pack + `<g transform="translate(34,50) rotate(-8) scale(0.55)">${wrench(p)}</g>`;
  return { weapon, offhand: '', back, fx };
}

// ---- Cyber Recon rifle: muzzle -124, butt +55 -------------------------------
function cyberGear(p) {
  const weapon =
    R(-4, -124, 8, 14, 2, u(p, 'mint'), 1.4) +                        // muzzle brake
    R(-4.5, -112, 9, 56, 2, u(p, 'charcoal'), 1.5) +                  // barrel
    R(-9, -98, 18, 42, 4, u(p, 'charcoal'), 1.6) +                    // handguard
    L('M-7,-94 L-7,-60 M-3,-94 L-3,-60 M3,-94 L3,-60 M7,-94 L7,-60', '#14b38a', 1.2, 0.7) +
    R(-7, -84, 14, 3, 1, u(p, 'mint'), 0.8) +
    R(-6, -78, 12, 12, 3, u(p, 'charcoal'), 1.4) +                    // optical sight
    C(0, -84, 3.4, u(p, 'mint'), 1) +
    R(-10, -64, 20, 30, 6, u(p, 'charcoal'), 1.6) +                   // receiver
    L('M-9,-58 L9,-58', '#4fe0b0', 1, 0.7) +
    R(-8, -30, 16, 52, 4, u(p, 'charcoal'), 1.6) +                    // magazine
    L('M-4,-24 L-4,16 M4,-24 L4,16', '#2b78ff', 1, 0.75) +
    R(-6, -8, 12, 24, 4, u(p, 'charcoal'), 1.5) +                     // pistol grip
    P('M-8,22 L8,22 L11,55 L-11,55 Z', u(p, 'charcoal'), 1.6) +       // stock
    R(-12, 50, 24, 6, 2, '#1b1f26', 1.2) +                            // butt pad
    HI('M-7,-120 L-7,-72', 1, 0.5);
  const fx = `<path d="M0,-134 L2,-128 L8,-130 L3,-126 L0,-120 L-3,-126 L-8,-130 L-2,-128 Z" fill="#6ff3ff" opacity="0.9"/>` +
    `<circle cx="0" cy="-126" r="6" fill="url(#${p}-glow)"/>`;
  // Tech pack: charcoal shell, mint strips, blue vent lights
  const back =
    R(-44, -2, 88, 78, 12, u(p, 'pack'), 1.8) +
    L('M-36,8 L-36,64 M36,8 L36,64 M-20,10 L-20,60 M20,10 L20,60', '#4fe0b0', 1.4, 0.7) +
    R(-30, 26, 60, 5, 2, u(p, 'mint'), 1.1) +
    R(-30, 48, 60, 5, 2, '#2b78ff', 1.1) +
    L('M-10,-2 L-14,-30 M10,-2 L14,-30', '#2d323b', 2.2) +
    C(-14, -31, 3, u(p, 'mint'), 1) + C(14, -31, 3, u(p, 'mint'), 1);
  return { weapon, offhand: '', back, fx };
}

// ---- AI energy blade: tip -166, butt +14; 8 faceted icicle feathers ---------
// Back-space roots (+-32,55); tips per side (+x side given; mirrored for -x).
const FEATHERS = [[180, -88], [169, -11], [148, 43], [124, 101]];
function aiFeather(p, side, tx, ty) {
  const Rx = 32 * side, Ry = 55, Tx = tx * side, Ty = ty;
  const dx = Tx - Rx, dy = Ty - Ry, Ln = Math.hypot(dx, dy);
  const ux = dx / Ln, uy = dy / Ln, nx = -uy, ny = ux, W = 9;
  const wAt = (t) => W * Math.sin(Math.PI * (0.08 + 0.87 * t));
  const pt = (t, o) => [Rx + ux * Ln * t + nx * o * wAt(t), Ry + uy * Ln * t + ny * o * wAt(t)];
  const f = (q) => q.map((v) => v.toFixed(1)).join(',');
  const A = `M${Rx},${Ry} L${f(pt(0.25, 1))} L${f(pt(0.5, 1))} L${f(pt(0.75, 1))} L${Tx},${Ty} Z`;
  const B = `M${Rx},${Ry} L${Tx},${Ty} L${f(pt(0.75, -1))} L${f(pt(0.5, -1))} L${f(pt(0.25, -1))} Z`;
  const spine = `M${Rx},${Ry} L${Tx},${Ty}`;
  return `<path d="${spine}" fill="none" stroke="#2fd8f0" stroke-width="5" stroke-opacity="0.22" stroke-linecap="round"/>` +
    `<path d="${A}" fill="url(#${p}-feather)" stroke="#0c7fa0" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="${B}" fill="url(#${p}-featherB)" stroke="#0c7fa0" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="${spine}" fill="none" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.8" stroke-linecap="round"/>`;
}
function aiGear(p) {
  const weapon =
    `<path d="M-5,-8 L-5,-150 L0,-166 L5,-150 L5,-8 Z" fill="#5fe9ff" fill-opacity="0.45" stroke="#0c7fa0" stroke-width="1"/>` +
    `<path d="M-5,-8 L-5,-150 L0,-166 L5,-150 L5,-8 Z" fill="none" stroke="#9ff6ff" stroke-width="7" stroke-opacity="0.22"/>` +
    L('M0,-12 L0,-158', '#ffffff', 2, 0.95) +
    L('M-6,-14 L-6,-150 M6,-14 L6,-150', '#9ff6ff', 1.2, 0.65) +
    P('M-14,-4 L14,-4 L12,4 L-12,4 Z', u(p, 'gunmetal'), 1.4) +        // guard
    R(-3.5, 4, 7, 6, 2, '#2b3442', 1.2) +                              // grip
    C(0, -2, 2.2, '#6ff3ff', 0.8) +                                    // emitter
    C(0, 11, 4, u(p, 'gunmetal'), 1.3) +                               // pommel
    L('M-7,-14 L7,-14', '#6ff3ff', 0.9, 0.7);
  const fx = `<circle cx="0" cy="-166" r="8" fill="url(#${p}-glow)"/>` +
    `<path d="M0,-176 L1.5,-168 L8,-166 L1.5,-164 L0,-156 L-1.5,-164 L-8,-166 L-1.5,-168 Z" fill="#dffcff" opacity="0.85"/>`;
  const back = FEATHERS.map(([x, y]) => aiFeather(p, 1, x, y)).join('') +
    FEATHERS.map(([x, y]) => aiFeather(p, -1, x, y)).join('');
  return { weapon, offhand: '', back, fx };
}

const BUILDERS = { stone: stoneGear, bronze: bronzeGear, medieval: medievalGear, steam: steamGear, cyber: cyberGear, ai: aiGear };
export const GEAR_IDS = Object.keys(BUILDERS);
export function gear(id, prefix = 'g') {
  const build = BUILDERS[id] || BUILDERS.stone;
  const p = `${prefix}-wpn`;
  const out = build(p);
  return { defs: defsFor(p), weapon: out.weapon, offhand: out.offhand, back: out.back, fx: out.fx };
}
