import { gear } from './weapons.js';
// C2 outfits: six costume, limb, weapon, back and FX sets (chunky chibi illustrated, cel-shaded).
// Contract: outfit(id, prefix) -> {defs, back, torso, upperArm, forearm, hand, thigh, shin, weapon, offhand, fx}
// Torso origin = neck (0,0). Limbs local to joint, neutral points DOWN. Weapon grip (0,0), tip up (-y).
// Offhand centred (0,0), screen right. Limb fragments carry no id attributes; refs via url(#prefix-...) from defs.
const INK = '#322737';

const sh = (d, fill, w = 2.4, extra = '') =>
  `<path d="${d}" fill="${fill}"${w ? ` stroke="${INK}" stroke-width="${w}"` : ''} stroke-linejoin="round" stroke-linecap="round"${extra ? ' ' + extra : ''}/>`;
const ln = (d, c = INK, w = 1.4, o = 1) =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round"/>`;
const hi = (d, w = 1.6, o = 0.6) => ln(d, '#ffffff', w, o);
const dk = (d, o = 0.25) => `<path d="${d}" fill="${INK}" fill-opacity="${o}"/>`;
const dot = (x, y, r, fill, w = 1.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="${w}"/>`;
const lin = (id, x1, y1, x2, y2, stops) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const rad = (id, cx, cy, r, stops) =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
const rays = (cx, cy, r0, r1, n, c, w, o) => {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = (i * 360 / n) * Math.PI / 180;
    s += `<path d="M${(cx + Math.cos(a) * r0).toFixed(1)},${(cy + Math.sin(a) * r0).toFixed(1)} L${(cx + Math.cos(a) * r1).toFixed(1)},${(cy + Math.sin(a) * r1).toFixed(1)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;
  }
  return s;
};
const NECK = 'M-9,-14 L9,-14 L10,10 L-10,10 Z';
const TORSO = 'M-12,-12 Q-3,-8 12,-12 Q16,-2 30,4 Q40,10 39,20 Q39,34 36,46 L26,76 Q24,90 22,98 L-22,98 Q-24,90 -26,76 L-36,46 Q-39,34 -39,20 Q-40,10 -30,4 Q-16,-2 -12,-12 Z';
const SKIRT = 'M-24,94 L24,94 Q31,108 34,122 L-34,122 Q-31,108 -24,94 Z';
const UARM = 'M-15,4 Q0,0 15,4 L13,52 Q0,56 -13,52 Z';
const FARM = 'M-12,0 Q0,-3 12,0 L11,46 Q0,50 -11,46 Z';
const HAND = 'M-10,-10 Q0,-14 10,-10 L11,8 Q0,14 -11,8 Z';
const THIGH = 'M-18,-4 Q0,-6 18,-4 L17,58 Q0,62 -17,58 Z';
const SHIN = 'M-14,0 Q0,-3 14,0 L13,58 Q0,62 -13,58 Z';

// Rev2 shared helpers: overlapping joints, curled fists, toe-forward boots (boot toe extends +x; rig mirrors).
const FIST = (f, k = '#4a2b18') =>
  `<path d="M-13,-12 Q0,-17 13,-12 L14,4 Q12,14 4,16 L-6,16 Q-13,12 -14,4 Z" fill="${f}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>` +
  `<ellipse cx="13" cy="-2" rx="4.6" ry="7" fill="${f}" stroke="${INK}" stroke-width="1.8"/>` +
  ln('M-8,3 L8,3 M-8,8 L6,8', k, 1.1, 0.7) +
  `<circle cx="-8" cy="13" r="3.6" fill="${f}" stroke="${INK}" stroke-width="1.2"/>` +
  `<circle cx="-2" cy="15" r="3.6" fill="${f}" stroke="${INK}" stroke-width="1.2"/>` +
  `<circle cx="4" cy="14" r="3.4" fill="${f}" stroke="${INK}" stroke-width="1.2"/>` +
  hi('M-9,-9 Q-3,-14 6,-12', 1.5, 0.8) + hi('M-10,2 Q-10,8 -8,10', 1.2, 0.5);
const BOOT = (f, sole, strap = '#1a0f06') =>
  `<path d="M-16,38 Q0,34 16,38 L18,60 Q26,62 31,68 Q35,73 31,77 L-18,79 Q-21,70 -18,60 Z" fill="${f}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
  `<path d="M-19,71 L31,71 Q34,74 31,77 L-19,79 Z" fill="${sole}" stroke="${INK}" stroke-width="2"/>` +
  ln('M-19,74 L30,74 M-19,76.5 L28,76.5', '#ffffff', 0.9, 0.35) +
  ln('M-16,46 L16,46 M-17,58 L18,58', strap, 1.5, 0.85) +
  dot(0, 52, 2.2, '#fff1c0', 0.9) +
  hi('M-12,42 Q-12,54 -12,64', 1.6, 0.8) + dk('M14,60 Q24,62 31,68', 0.2);
const KNEE = (f, rim = '#ffffff') =>
  `<circle cx="0" cy="2" r="11" fill="${f}" stroke="${INK}" stroke-width="2"/>` + hi('M-6,-4 Q-2,-8 4,-7', 1.4, 0.8);
const ellipseFluff = (x, y, w) =>
  `<path d="M${x - w},${y} Q${x - w + 4},${y - 7} ${x - w + 9},${y - 1} Q${x - 2},${y - 9} ${x + 4},${y - 1} Q${x + w - 3},${y - 8} ${x + w},${y} Q${x + w - 4},${y + 6} ${x + 2},${y + 4} Q${x - 4},${y + 7} ${x - w},${y} Z" fill="#fff1d4" stroke="${INK}" stroke-width="1.2" stroke-opacity="0.8"/>`;

// Stone Huntress -------------------------------------------------------------
function stone(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const DRESS = 'M-13,-10 Q0,-3 13,-10 Q18,2 36,8 Q41,20 38,36 L27,76 Q29,92 33,104 Q37,112 35,118 L-30,126 Q-37,116 -34,104 Q-28,90 -26,76 L-38,36 Q-41,20 -36,8 Q-18,2 -13,-10 Z';
  const defs = [
    lin(id('fur'), -40, -10, 40, 124, [[0, '#e7b879'], [0.45, '#c98a48'], [1, '#8c5528']]),
    lin(id('skin'), -16, 0, 16, 0, [[0, '#d68b63'], [0.5, '#bd754f'], [1, '#8f4f33']]),
    lin(id('leather'), -20, 0, 20, 0, [[0, '#a2683c'], [0.5, '#7a4a28'], [1, '#4a2b18']]),
    lin(id('wood'), -6, 0, 6, 0, [[0, '#e3bd86'], [0.5, '#b68450'], [1, '#6e4520']]),
    lin(id('flint'), -14, 0, 14, 0, [[0, '#dfe6ee'], [0.4, '#8f9aa8'], [0.75, '#4d5667'], [1, '#2c3340']]),
    lin(id('rawhide'), -12, 0, 12, 0, [[0, '#f0d7a4'], [0.6, '#c49a5e'], [1, '#7d5530']]),
    `<pattern id="${id('tuft')}" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M1,6 Q2.5,1.5 4,6 M4,6 Q5.5,2.5 7,5" fill="none" stroke="#fff6e0" stroke-width="1.1"/></pattern>`,
    `<clipPath id="${id('dressClip')}"><path d="${DRESS}"/></clipPath>`,
    rad(id('dust'), 0, -200, 44, [[0, '#f3e1b5', 0.7], [1, '#f3e1b5', 0]]),
  ].join('');
  const stripes = [
    'M-42,2 Q-24,12 -20,26', 'M-40,30 Q-22,40 -18,58', 'M-36,58 Q-20,68 -22,84', 'M-30,84 Q-16,90 -20,104',
    'M42,6 Q24,18 22,34', 'M40,38 Q26,48 24,64', 'M38,68 Q26,78 28,96', 'M6,-4 Q12,14 2,30',
    'M-6,48 Q-2,60 -10,78', 'M16,-2 Q18,14 12,22',
  ].map((d) => `<path d="${d}" fill="none" stroke="#3f2214" stroke-width="5" stroke-linecap="round" opacity="0.8"/>`).join('');
  const feathers = [[24, -102, '#f0e0c0'], [30, -110, '#b36b38'], [36, -102, '#f0e0c0'], [27, -96, '#d3a06a'], [34, -94, '#8a4a25']]
    .map(([x, y, c]) => `<path d="M${x},${y} Q${x + 8},${y - 14} ${x + 1},${y - 30} Q${x - 6},${y - 12} ${x},${y} Z" fill="${c}" stroke="${INK}" stroke-width="1.2"/>`).join('');
  const torso =
    `<path d="${NECK}" fill="${u('skin')}"/>` +
    sh('M-22,-10 Q0,-4 22,-10 Q36,2 40,30 L36,46 Q30,60 36,78 Q40,100 40,126 L24,126 L16,138 L4,128 L-6,138 L-18,128 L-40,126 Q-40,100 -36,78 Q-30,60 -36,46 L-40,30 Q-36,2 -22,-10 Z', u('fur'), 2.4) +
    `<g clip-path="url(#${id('dressClip')})">` +
      ['M-40,8 Q-22,18 -22,34', 'M-42,28 Q-24,36 -26,54', 'M-40,58 Q-24,64 -28,82', 'M-34,92 Q-18,96 -22,116',
       'M40,6 Q22,18 22,34', 'M40,30 Q24,40 26,58', 'M38,62 Q26,72 28,90', 'M34,100 Q22,108 24,124',
       'M-4,-2 Q4,14 -2,30', 'M6,28 Q0,40 8,54', 'M-6,50 Q-2,60 -8,74'].map((d) =>
        ln(d, '#2a180c', 7, 0.55) + ln(d, '#ffb536', 4.4, 0.95)).join('') +
      dk('M-40,126 L40,126 L40,80 Q0,90 -40,80 Z', 0.14) + hi('M-30,40 Q-24,20 -18,6', 2, 0.35) + hi('M26,40 Q30,62 26,82', 1.6, 0.3) +
    `</g>` +
    ln('M-22,-10 Q0,-4 22,-10', '#fff3d8', 6) + ln('M-22,-10 Q0,-4 22,-10', `url(#${id('tuft')})`, 6, 1) +
    ln('M-40,126 L-18,128 L-6,138 L4,128 L16,138 L24,126 L40,126', '#fff3d8', 5) +
    ln('M-40,126 L-18,128 L-6,138 L4,128 L16,138 L24,126 L40,126', `url(#${id('tuft')})`, 5, 1) +
    ln('M-30,132 L-26,142 L-22,133 L-16,144 L-10,134 L-4,144 L2,134 L8,144 L14,134 L20,143 L26,133 L30,140', '#fff1d4', 3.2) +
    ln('M-30,132 L-26,142 L-22,133 L-16,144 L-10,134 L-4,144 L2,134 L8,144 L14,134 L20,143 L26,133 L30,140', '#2a180c', 0.9, 0.5) +
    sh('M-38,74 Q0,84 38,74 L38,86 Q0,96 -38,86 Z', u('leather'), 1.6) +
    dot(0, 80, 4, '#e7d2a0', 1.1) +
    ln('M-30,-8 Q0,22 28,-6', '#4a2b18', 4.4) + ln('M-30,-8 Q0,22 28,-6', '#c49a5e', 1.4, 0.85) +
    [[-10, 6], [-5, 10], [0, 12], [5, 10], [10, 6]].map(([x, y]) => dot(x, y, 2.8, '#fff6e4', 1)).join('') +
    sh('M-4,20 Q0,30 4,20 Q2,26 0,36 Q-2,26 -4,20 Z', '#f5ead0', 1.2) + hi('M-2,22 Q0,26 1,20', 1, 0.8);
  const upperArm =
    `<path d="M-16,-8 Q0,-14 16,-8 Q22,8 18,24 Q0,30 -18,24 Q-22,8 -16,-8 Z" fill="${u('fur')}" stroke="${INK}" stroke-width="2.4"/>` +
    ln('M-16,-4 Q0,-8 16,-4 M-14,4 L-12,10 M-4,2 L-2,10 M8,2 L10,10', '#fff6e0', 1.4, 0.8) +
    sh('M-14,4 Q0,-1 14,4 Q16,26 12,52 Q0,60 -12,52 Q-16,26 -14,4 Z', u('skin'), 2.4) +
    dk('M-10,28 Q0,34 10,28 L10,52 Q0,58 -10,52 Z', 0.18) + hi('M-8,8 Q-9,28 -8,40', 1.8, 0.45) +
    ln('M-12,2 Q0,0 12,2', `url(#${id('tuft')})`, 3.6, 0.9);
  const forearm =
    sh('M-12,-10 Q0,-13 12,-10 L12,0 Q14,22 11,46 Q0,50 -11,46 Q-14,22 -12,0 Z', u('skin'), 2.4) +
    sh('M-15,-2 Q0,-5 15,-2 L15,26 Q0,30 -15,26 Z', u('rawhide'), 2.2) +
    ln('M-13,4 L13,4 M-13,10 L13,10 M-13,18 L13,18 M-13,24 L13,24', '#6a4324', 1.1, 0.75) +
    ln('M-9,2 L-9,27 M9,2 L9,27', '#6a4324', 1.3, 0.6) +
    dk('M-11,34 Q0,40 11,34 L11,46 Q0,50 -11,46 Z', 0.2) + hi('M-9,36 Q-9,42 -7,46', 1.2, 0.5);
  const hand = FIST(u('skin'), '#6a2f1a') + sh('M-14,-14 Q0,-19 14,-14 L14,-8 Q0,-4 -14,-8 Z', u('leather'), 1.4);
  const thigh =
    `<path d="M-20,-6 Q0,-12 20,-6 L22,30 Q24,56 22,70 Q0,74 -22,70 Q-24,56 -22,30 Z" fill="${u('fur')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    ln('M-6,8 Q-8,30 -4,62', '#2a180c', 6, 0.55) + ln('M-6,8 Q-8,30 -4,62', '#ffb536', 2, 0.85) +
    ln('M10,8 Q12,30 9,62', '#2a180c', 6, 0.55) + ln('M10,8 Q12,30 9,62', '#ffb536', 2, 0.85) +
    ln('M-20,-2 Q0,-7 20,-2', `url(#${id('tuft')})`, 3.6, 0.9) + hi('M-14,14 Q-16,34 -14,54', 1.6, 0.4);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('skin')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('skin')) +
    sh('M-17,34 Q0,30 17,34 L17,42 Q0,46 -17,42 Z', u('rawhide'), 2) +
    ln('M-14,38 L10,46 M14,38 L-8,46', '#6a4324', 1.1, 0.7) +
    ellipseFluff(0, 36, 16) +
    BOOT(u('leather'), u('rawhide')) + ln('M-14,64 L10,68 M14,64 L-6,70', '#d9b77c', 1.4, 0.9);
  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

// Bronze Amazon -------------------------------------------------------------
function bronze(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const defs = [
    lin(id('gold'), -40, 0, 40, 0, [[0, '#fff0b0'], [0.25, '#f3c75a'], [0.6, '#b97f22'], [1, '#6c4410']]),
    lin(id('goldV'), 0, 0, 0, 1, [[0, '#ffe59a'], [0.5, '#c7902c'], [1, '#7a4b14']]),
    lin(id('goldL'), -18, 0, 18, 0, [[0, '#ffe79e'], [0.5, '#d69a36'], [1, '#7a4c17']]),
    lin(id('skin'), -16, 0, 16, 0, [[0, '#ecac7c'], [0.5, '#df9864'], [1, '#a86a40']]),
    lin(id('red'), -20, 0, 20, 0, [[0, '#d2473a'], [0.5, '#9e2a22'], [1, '#5a140f']]),
    lin(id('bronze'), -30, 0, 30, 0, [[0, '#f2c27d'], [0.45, '#b97a3c'], [1, '#5b3519']]),
    rad(id('shieldR'), -12, -18, 70, [[0, '#ffe9a8'], [0.45, '#c9902e'], [1, '#6a4313']]),
    rad(id('boss'), -6, -6, 16, [[0, '#fff7cf'], [0.6, '#d9a040'], [1, '#6a4313']]),
    rad(id('glow'), 0, -190, 60, [[0, '#ffe38a', 0.85], [1, '#ffe38a', 0]]),
  ].join('');
  const emboss = (d) => ln(d, '#fff3c0', 1.4, 0.7) + ln(d, INK, 0.8, 0.45);
  const torso =
    `<path d="${NECK}" fill="${u('skin')}"/>` +
    sh('M-14,-12 Q0,-6 14,-12 Q24,-4 40,6 Q46,20 40,38 Q36,56 28,74 Q24,90 26,100 L-26,100 Q-24,90 -28,74 Q-36,56 -40,38 Q-46,20 -40,6 Q-24,-4 -14,-12 Z', u('gold'), 2.4) +
    ln('M0,-4 L0,84', '#fff2b8', 1.2, 0.55) +
    [[-12, 18], [0, 16], [12, 18], [-8, 34], [8, 34], [0, 52]].map(([x, y]) => `<path d="M${x - 6},${y} Q${x},${y - 6} ${x + 6},${y} Q${x},${y + 5} ${x - 6},${y} Z" fill="none" stroke="#7a4b14" stroke-width="1.4" opacity="0.7"/>`).join('') +
    hi('M-30,18 Q-30,40 -26,60', 2.2, 0.7) + hi('M28,18 Q30,40 26,58', 1.6, 0.35) +
    dot(0, 40, 3.6, u('boss'), 1.2) +
    sh('M-28,80 Q0,88 28,80 L28,90 Q0,98 -28,90 Z', u('goldV'), 2) +
    [-22, -11, 0, 11, 22].map((x) => dot(x, 84, 1.8, '#fff1c0', 0.8)).join('') +
    sh('M-30,96 Q0,104 30,96 L34,124 Q0,132 -34,124 Z', u('red'), 2.4) +
    [-26, -13, 0, 13, 26].map((x) => ln(`M${x},100 L${x * 1.1},128`, '#3a0f0b', 1.4, 0.7)).join('') +
    [[-24, 110], [-12, 112], [0, 114], [12, 112], [24, 110], [-18, 124], [6, 124], [22, 126]].map(([x, y]) => dot(x, y, 2.2, '#fff1c0', 0.9)).join('') +
    ln('M-34,124 Q0,132 34,124', '#f2c27d', 3) + hi('M-26,100 Q0,106 24,100', 1.2, 0.4);
  const upperArm =
    `<path d="M-18,-10 Q0,-16 18,-10 Q24,6 20,26 Q0,34 -20,26 Q-24,6 -18,-10 Z" fill="${u('gold')}" stroke="${INK}" stroke-width="2.4"/>` +
    sh('M-15,4 Q0,0 15,4 L13,52 Q0,60 -13,52 Z', u('gold'), 2.2) +
    ln('M-12,20 Q0,24 12,20 M-12,34 Q0,38 12,34 M-10,48 Q0,52 10,48', '#7a4b14', 1.2, 0.6) +
    hi('M-9,4 Q-10,24 -8,40', 1.8, 0.7) + dk('M-10,40 Q0,46 10,40 L11,56 Q0,60 -11,56 Z', 0.2);
  const forearm =
    sh('M-13,-10 Q0,-14 13,-10 L13,4 Q14,24 12,46 Q0,50 -12,46 Q-14,24 -13,4 Z', u('bronze'), 2.4) +
    sh('M-15,-4 Q0,-8 15,-4 L15,12 Q0,16 -15,12 Z', u('goldL'), 2) +
    ln('M-11,22 L11,22 M-11,30 L11,30 M-11,38 L11,38', '#5b3519', 1.2, 0.6) +
    hi('M-8,6 Q-9,24 -8,38', 1.6, 0.7);
  const hand = FIST(u('goldL'), '#6c4410');
  const thigh =
    `<path d="M-20,-6 Q0,-10 20,-6 L22,28 Q24,52 21,70 Q0,74 -21,70 Q-24,52 -22,28 Z" fill="${u('red')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    [16, 34, 52].map((y) => ln(`M-20,${y} Q0,${y + 4} 20,${y}`, '#3a0f0b', 1.4, 0.7)).join('') +
    [[-12, 20], [12, 20], [-12, 40], [12, 40], [-12, 60], [12, 60]].map(([x, y]) => dot(x, y, 2, '#fff1c0', 0.9)).join('') +
    hi('M-14,0 Q-16,22 -14,44', 1.6, 0.45);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('goldL')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('gold')) + ln('M-11,14 Q0,18 11,14 M-11,26 Q0,30 11,26', '#7a4b14', 1.2, 0.7) +
    BOOT(u('bronze'), u('goldL'), '#5b3519');

  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

// Medieval Knightess --------------------------------------------------------
function medieval(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const defs = [
    lin(id('silver'), -40, 0, 40, 0, [[0, '#ffffff'], [0.3, '#e3e9f2'], [0.65, '#9aa6b8'], [1, '#4f596b']]),
    lin(id('silverV'), 0, 0, 0, 1, [[0, '#f8fbff'], [0.5, '#b4bfcf'], [1, '#5a6578']]),
    lin(id('steel'), -20, 0, 20, 0, [[0, '#f1f6fb'], [0.45, '#8c98aa'], [1, '#3e4759']]),
    lin(id('blue'), -30, 0, 30, 0, [[0, '#5b8cf0'], [0.5, '#2a58c9'], [1, '#14307e']]),
    lin(id('gold'), -20, 0, 20, 0, [[0, '#fff3b5'], [0.5, '#d9a23a'], [1, '#7c4f15']]),
    lin(id('skin'), -16, 0, 16, 0, [[0, '#fbd0ab'], [0.5, '#f3bb93'], [1, '#c58764']]),
    lin(id('cape'), -40, 0, 40, 0, [[0, '#3f6fd8'], [0.5, '#1f4aa8'], [1, '#0d2559']]),
    lin(id('blade'), -8, 0, 8, 0, [[0, '#ffffff'], [0.35, '#e0e8f4'], [0.6, '#8794a8'], [1, '#3a4455']]),
    lin(id('grip'), -5, 0, 5, 0, [[0, '#3b6fd6'], [0.5, '#1d4aa6'], [1, '#0c2658']]),
    rad(id('shieldL'), -18, -30, 110, [[0, '#4a7fe0'], [0.6, '#1c3f9c'], [1, '#0b1d4d']]),
  ].join('');
  const torso =
    `<path d="${NECK}" fill="${u('skin')}"/>` +
    sh('M-14,-12 Q0,-6 14,-12 Q24,-4 40,6 Q46,20 40,38 Q36,56 28,74 Q24,90 26,100 L-26,100 Q-24,90 -28,74 Q-36,56 -40,38 Q-46,20 -40,6 Q-24,-4 -14,-12 Z', u('silver'), 2.4) +
    ln('M0,-4 L0,84', '#6f7b8f', 1.2, 0.7) + hi('M-26,4 Q-30,20 -26,40', 2, 0.9) + hi('M26,4 Q30,20 26,40', 1.6, 0.5) +
    sh('M-15,-10 L15,-10 L17,40 L26,124 L-26,124 L-17,40 Z', u('blue'), 2.4) +
    ln('M-17,40 L-26,124 M17,40 L26,124 M-15,-10 L15,-10', '#f1c24b', 2.6) +
    ln('M-9,-6 L-7,40 M9,-6 L7,40', '#f1c24b', 1, 0.6) +
    `<g transform="translate(0,36) scale(0.72)">` +
      sh('M-16,-14 Q-22,-4 -14,4 Q-22,12 -12,22 Q-2,18 0,28 Q2,18 12,22 Q22,12 14,4 Q22,-4 16,-14 Q6,-18 0,-10 Q-6,-18 -16,-14 Z', u('gold'), 1.8) +
      ln('M-8,-6 Q0,-2 8,-6 M-8,2 Q0,6 8,2', '#7c4f15', 1.2, 0.7) + dot(0, -2, 2.2, '#fff6c8', 0.8) +
    `</g>` +
    sh('M-28,78 Q0,86 28,78 L28,88 Q0,96 -28,88 Z', u('gold'), 2) +
    [-20, -10, 0, 10, 20].map((x) => dot(x, 84, 1.6, '#fff6c8', 0.8)).join('') +
    sh('M-27,94 Q0,100 27,94 L31,118 Q14,126 0,122 Q-14,126 -31,118 Z', u('silverV'), 2) +
    ln('M-18,100 L-22,118 M-6,102 L-7,122 M8,102 L7,122 M18,100 L22,118', '#4f596b', 1.2, 0.7) +
    sh('M-3,118 L3,118 L8,148 L0,156 L-8,148 Z', u('blue'), 2) + ln('M-3,118 L-8,148 L0,156 L8,148 L3,118', '#f1c24b', 2.2) +
    ln('M-27,94 Q0,100 27,94', '#f1c24b', 2.4) +
    [-20, -8, 4, 16].map((x) => dot(x, 125, 1.6, '#fff6c8', 0.8)).join('');
  const upperArm =
    sh('M-24,-12 Q0,-20 24,-12 Q30,6 26,26 Q0,34 -26,26 Q-30,6 -24,-12 Z', u('silver'), 2.4) +
    sh('M-14,4 Q0,0 14,4 L12,52 Q0,58 -12,52 Z', u('silver'), 2.2) +
    ln('M-22,-6 Q0,0 22,-6 M-12,14 Q0,18 12,14 M-12,30 Q0,34 12,30', '#6f7b8f', 1.2, 0.7) +
    dot(-18, 0, 2, u('gold'), 0.8) + hi('M-10,6 Q-11,22 -9,40', 1.8, 0.9);
  const forearm =
    sh('M-12,-10 Q0,-14 12,-10 L12,4 Q13,24 11,46 Q0,50 -11,46 Q-13,24 -12,4 Z', u('steel'), 2.4) +
    sh('M-14,-4 Q0,-8 14,-4 L14,8 Q0,12 -14,8 Z', u('silver'), 2) +
    ln('M-11,22 L11,22 M-11,32 L11,32', '#3e4759', 1.2, 0.7) + hi('M-7,6 Q-8,24 -6,40', 1.6, 0.9);
  const hand = FIST(u('steel'), '#3e4759');
  const thigh =
    `<path d="M-20,-6 Q0,-10 20,-6 L22,28 Q24,52 21,70 Q0,74 -21,70 Q-24,52 -22,28 Z" fill="${u('silver')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    ln('M-18,20 Q0,24 18,20 M-18,40 Q0,44 18,40 M-18,58 Q0,62 18,58', '#3e4759', 1.4, 0.7) + hi('M-14,0 Q-16,22 -14,44', 1.6, 0.9);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('silver')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('silver')) + dot(0, 2, 4, u('gold'), 1) + BOOT(u('steel'), u('gold'), '#3e4759');

  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

// Steam Engineer -----------------------------------------------------------
function steam(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const defs = [
    lin(id('leather'), -40, 0, 40, 0, [[0, '#b77a48'], [0.35, '#8e5a30'], [0.7, '#5c3a20'], [1, '#2e1c10']]),
    lin(id('leatherV'), 0, 0, 0, 1, [[0, '#a86e3e'], [1, '#3e2614']]),
    lin(id('cream'), -20, 0, 20, 0, [[0, '#fffbeb'], [0.6, '#eadcbc'], [1, '#b8a57e']]),
    lin(id('blue'), -20, 0, 20, 0, [[0, '#3f6fb8'], [0.5, '#264d8a'], [1, '#15305e']]),
    lin(id('brass'), -10, 0, 10, 0, [[0, '#fff0b0'], [0.5, '#c9953d'], [1, '#6e4a18']]),
    lin(id('copper'), -34, 0, 34, 0, [[0, '#f8b07a'], [0.4, '#c8713c'], [0.8, '#7a3a1c'], [1, '#43200f']]),
    lin(id('steel'), -20, 0, 20, 0, [[0, '#f5f8fb'], [0.45, '#8f9aab'], [1, '#3a4353']]),
    lin(id('skin'), -16, 0, 16, 0, [[0, '#f2be92'], [0.5, '#e6a073'], [1, '#a86444']]),
    lin(id('boot'), -16, 0, 16, 0, [[0, '#8e5a30'], [0.5, '#5c3a20'], [1, '#2a1a0e']]),
  ].join('');
  const torso =
    `<path d="${NECK}" fill="${u('skin')}"/>` +
    sh('M-14,-14 Q0,-8 14,-14 Q22,-4 40,4 Q46,20 42,40 Q40,66 44,96 Q48,118 56,132 Q28,122 0,128 Q-28,122 -56,132 Q-48,118 -44,96 Q-40,66 -42,40 Q-46,20 -40,4 Q-22,-4 -14,-14 Z', u('leather'), 2.4) +
    sh('M-11,-12 L11,-12 L13,60 L-13,60 Z', u('cream'), 2) +
    sh('M-11,-12 L-3,-12 L-12,4 L-16,-8 Z', '#fffbeb', 1.8) + sh('M11,-12 L3,-12 L12,4 L16,-8 Z', '#fffbeb', 1.8) +
    ln('M-6,-8 L0,6 L6,-8', '#8e7a50', 1.2, 0.8) +
    ln('M-12,-12 L-16,36 M12,-12 L16,36', '#2e1c10', 1.6, 0.8) +
    sh('M-38,8 Q-28,0 -18,-2 L-14,36 L-30,56 Q-40,40 -38,8 Z', u('leather'), 1.6) +
    [[-8, 16], [8, 16], [-8, 36], [8, 36]].map(([x, y]) => dot(x, y, 3.6, u('brass'), 1.2)).join('') +
    sh('M-40,76 L40,76 L40,86 L-40,86 Z', u('leatherV'), 1.8) + sh('M-7,72 L7,72 L7,90 L-7,90 Z', u('brass'), 1.8) +
    hi('M-38,10 Q-38,30 -34,50', 2, 0.6) + hi('M32,8 Q36,30 34,50', 1.6, 0.35) +
    ln('M-24,94 L-56,132 M24,94 L56,132', '#2e1c10', 1.2, 0.6);
  const upperArm =
    sh('M-18,-10 Q0,-16 18,-10 Q24,6 20,26 Q0,34 -20,26 Q-24,6 -18,-10 Z', u('leather'), 2.4) +
    sh(UARM, u('leather'), 2.2) + ln('M-12,12 L12,12 M-12,36 L12,36', '#2e1c10', 1.4, 0.7) + dot(0, 26, 3, u('brass'), 1.2) + hi('M-9,6 Q-10,24 -8,40', 1.8, 0.6);
  const forearm =
    sh('M-12,-10 Q0,-14 12,-10 L12,4 Q13,24 11,46 Q0,50 -11,46 Q-13,24 -12,4 Z', u('leatherV'), 2.4) +
    sh('M-14,26 L14,26 L13,38 L-13,38 Z', u('cream'), 2) + dot(0, 32, 2.4, u('brass'), 1) + hi('M-8,4 Q-9,20 -7,26', 1.4, 0.6);
  const hand = FIST(u('leather'), '#2e1c10');
  const thigh =
    `<path d="M-20,-6 Q0,-10 20,-6 L22,28 Q24,52 21,70 Q0,74 -21,70 Q-24,52 -22,28 Z" fill="${u('blue')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    ln('M-7,4 L-8,62 M7,4 L8,62', '#15305e', 1.4, 0.6) + hi('M-14,4 Q-16,24 -14,44', 1.6, 0.5);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('blue')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('blue')) + sh('M-17,30 Q0,24 17,30 L17,40 Q0,44 -17,40 Z', u('boot'), 1.8) + BOOT(u('boot'), u('brass'), '#1a0f06');

  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

// Cyber Recon ---------------------------------------------------------------
function cyber(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const defs = [
    lin(id('graphite'), -40, 0, 40, 0, [[0, '#7a808c'], [0.35, '#4a505c'], [0.75, '#262a33'], [1, '#14171d']]),
    lin(id('graphiteV'), 0, 0, 0, 1, [[0, '#5b616d'], [1, '#1c2027']]),
    lin(id('plate'), -20, 0, 20, 0, [[0, '#9aa1ad'], [0.5, '#4a505c'], [1, '#1b1f26']]),
    lin(id('skin'), -16, 0, 16, 0, [[0, '#f8c79a'], [0.5, '#efb484'], [1, '#b5785a']]),
    lin(id('barrel'), -8, 0, 8, 0, [[0, '#8a909c'], [0.5, '#2e3440'], [1, '#101318']]),
    rad(id('holo'), 0, 0, 60, [[0, '#7ff7ff', 0.45], [1, '#3ef0ff', 0.05]]),
    rad(id('lens'), 0, 0, 14, [[0, '#ffffff'], [0.4, '#3ef0ff'], [1, '#0a5f72']]),
  ].join('');
  const glow = (d, w = 1.6, o = 0.95) => ln(d, '#3ef0ff', w + 2.2, 0.25) + ln(d, '#c9fbff', w, o);
  const torso =
    `<path d="${NECK}" fill="${u('skin')}"/>` +
    sh('M-14,-16 Q0,-22 14,-16 L16,-4 Q0,2 -16,-4 Z', u('plate'), 2) +
    sh('M-14,-12 Q0,-6 14,-12 Q24,-4 40,6 Q46,20 40,38 Q36,56 28,74 Q24,90 26,100 L-26,100 Q-24,90 -28,74 Q-36,56 -40,38 Q-46,20 -40,6 Q-24,-4 -14,-12 Z', u('graphite'), 2.4) +
    ln('M-30,12 Q0,20 30,12 M-30,32 Q0,40 30,32 M-28,52 Q0,60 28,52 M-26,72 Q0,80 26,72', '#0d1015', 1.6, 0.75) +
    ln('M0,-8 L0,96', '#3ef0ff', 1.8, 0.85) +
    sh('M-22,26 L-10,22 L-10,40 L-22,44 Z', u('plate'), 1.6) + sh('M22,26 L10,22 L10,40 L22,44 Z', u('plate'), 1.6) +
    ln('M-20,34 L-12,33 M20,34 L12,33', '#3ef0ff', 1.6, 0.9) +
    sh('M-26,80 Q0,88 26,80 L26,100 Q0,108 -26,100 Z', u('graphiteV'), 1.8) +
    sh('M-22,84 L-10,84 L-10,98 L-22,98 Z', u('plate'), 1.4) + sh('M10,84 L22,84 L22,98 L10,98 Z', u('plate'), 1.4) +
    ln('M-14,91 L14,91', '#3ef0ff', 1.6, 0.9) +
    sh('M-40,4 L-28,0 L-24,30 L-44,40 Z', u('plate'), 2.4) + sh('M40,4 L28,0 L24,30 L44,40 Z', u('plate'), 2.4) +
    ln('M-40,20 L-30,16 M40,20 L30,16', '#3ef0ff', 1.4, 0.9) +
    `<circle cx="0" cy="30" r="20" fill="${u('holo')}" opacity="0.7"/>` + `<circle cx="0" cy="30" r="5" fill="#dffcff" stroke="#3ef0ff" stroke-width="1.4"/>`;
  const upperArm =
    sh('M-18,-10 Q0,-16 18,-10 Q24,6 20,26 Q0,34 -20,26 Q-24,6 -18,-10 Z', u('plate'), 2.4) +
    sh(UARM, u('graphite'), 2.2) + ln('M-13,14 L13,14 M-13,30 L13,30 M-12,44 L12,44', '#0d1015', 1.4, 0.75) + ln('M-6,4 L-6,52', '#3ef0ff', 1.4, 0.8);
  const forearm =
    sh('M-12,-10 Q0,-14 12,-10 L12,4 Q13,24 11,46 Q0,50 -11,46 Q-13,24 -12,4 Z', u('plate'), 2.4) +
    ln('M-11,16 L11,16 M-11,32 L11,32', '#0d1015', 1.3, 0.75) + ln('M0,2 L0,44', '#3ef0ff', 1.2, 0.85);
  const hand = FIST(u('graphite'), '#0d1015') + `<circle cx="0" cy="-10" r="2.4" fill="#3ef0ff"/>`;
  const thigh =
    `<path d="M-20,-6 Q0,-10 20,-6 L22,28 Q24,52 21,70 Q0,74 -21,70 Q-24,52 -22,28 Z" fill="${u('graphite')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    ln('M-19,16 L19,16 M-19,32 L19,32 M-18,50 L18,50', '#0d1015', 1.3, 0.7) +
    sh('M-9,6 L9,6 L10,22 L-10,22 Z', u('plate'), 1.6) + ln('M-14,30 L-14,50', '#3ef0ff', 1.2, 0.8);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('graphite')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('plate')) + ln('M-8,8 L-8,34', '#3ef0ff', 1.2, 0.8) + BOOT(u('plate'), '#3ef0ff', '#0d1015');

  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

// AI Sentinel ---------------------------------------------------------------
function ai(p) {
  const id = (n) => `${p}-${n}`;
  const u = (n) => `url(#${id(n)})`;
  const defs = [
    lin(id('pearl'), -42, 0, 42, 0, [[0, '#ffffff'], [0.3, '#f1f6fb'], [0.7, '#b9c6d6'], [1, '#6f7e95']]),
    lin(id('joint'), -14, 0, 14, 0, [[0, '#5a6375'], [0.5, '#262c39'], [1, '#0d1018']]),
    rad(id('core'), 0, 30, 22, [[0, '#ffffff', 1], [0.25, '#7ff7ff', 1], [0.7, '#1ac8e0', 0.75], [1, '#1ac8e0', 0]]),
    rad(id('orb'), 0, 0, 26, [[0, '#ffffff', 1], [0.35, '#6ef4ff', 0.9], [1, '#0a8fb0', 0.2]]),
    lin(id('blade'), 0, -170, 0, 0, [[0, '#f5ffff', 0.95], [0.4, '#7ff3ff', 0.7], [1, '#1aa5c4', 0.35]]),
    lin(id('wing'), 0, -100, 0, 0, [[0, '#e8ffff', 0.95], [0.5, '#56e6ff', 0.6], [1, '#0c7fa0', 0.25]]),
    rad(id('aura'), 0, -90, 180, [[0, '#7ff7ff', 0.35], [1, '#7ff7ff', 0]]),
    `<filter id="${id('bloom')}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>`,
  ].join('');
  // two layered crystalline wings, span ~385 total, anchored at shoulders
  const shards = (s) => [
    { tx: 170, ty: -200, b1: -36, b2: -12 }, { tx: 160, ty: -150, b1: -30, b2: -4 },
    { tx: 148, ty: -100, b1: -24, b2: 6 }, { tx: 120, ty: -50, b1: -18, b2: 14 },
  ].map((r, i) => {
    const x = (v) => (s * v).toFixed(1);
    const d = `M${x(20)},${-40 + i * 6} L${x(r.tx)},${r.ty} L${x(r.b1 + 80)},${r.ty + 46} L${x(r.b2 + 56)},${r.ty + 88} L${x(24)},${-18 + i * 6} Z`;
    return `<path d="${d}" fill="${u('wing')}" stroke="#0c7fa0" stroke-width="1.8" stroke-linejoin="round" opacity="${(0.95 - i * 0.06).toFixed(2)}"/>` +
      `<path d="M${x(30)},${-30 + i * 6} L${x(r.tx - 20)},${r.ty + 8}" stroke="#ffffff" stroke-width="1.6" opacity="0.7" fill="none"/>`;
  }).join('');
  const torso =
    `<path d="${NECK}" fill="${u('joint')}"/>` +
    sh('M-14,-12 Q0,-6 14,-12 Q24,-4 40,6 Q46,20 40,38 Q36,56 28,74 Q24,90 26,100 L-26,100 Q-24,90 -28,74 Q-36,56 -40,38 Q-46,20 -40,6 Q-24,-4 -14,-12 Z', u('pearl'), 2.4) +
    [30, 44, 58, 72].map((y, i) => ln(`M-22,${y} Q0,${y + 6} 22,${y}`, '#5a6375', 1.4, 0.8)).join('') +
    ln('M0,-4 L0,84', '#5a6375', 1.2, 0.6) +
    sh('M-30,20 Q-24,16 -20,24 L-22,66 Q-30,58 -30,40 Z', u('joint'), 1.6) + sh('M30,20 Q24,16 20,24 L22,66 Q30,58 30,40 Z', u('joint'), 1.6) +
    `<circle cx="0" cy="36" r="20" fill="${u('core')}" opacity="0.85"/>` + `<circle cx="0" cy="36" r="9" fill="${u('core')}" stroke="${INK}" stroke-width="1.4"/>` +
    hi('M-30,14 Q-30,24 -26,34', 2, 0.9) +
    sh('M-26,96 Q0,102 26,96 L26,104 Q0,110 -26,104 Z', u('joint'), 1.6) +
    `<ellipse cx="-40" cy="16" rx="12" ry="13" fill="${u('pearl')}" stroke="${INK}" stroke-width="2.2"/>` +
    `<ellipse cx="40" cy="16" rx="12" ry="13" fill="${u('pearl')}" stroke="${INK}" stroke-width="2.2"/>` +
    ln('M-40,8 Q-34,4 -28,8 M40,8 Q34,4 28,8 M-40,24 Q-34,28 -28,24 M40,24 Q34,28 28,24', '#7ff7ff', 1.2, 0.9);
  const upperArm =
    sh('M-18,-10 Q0,-16 18,-10 Q24,6 20,26 Q0,34 -20,26 Q-24,6 -18,-10 Z', u('pearl'), 2.4) +
    sh(UARM, u('pearl'), 2.2) + `<rect x="-12" y="40" width="24" height="10" rx="4" fill="${u('joint')}" stroke="${INK}" stroke-width="1.4"/>` + hi('M-9,10 Q-10,26 -8,40', 1.8, 0.9);
  const forearm =
    sh('M-12,-10 Q0,-14 12,-10 L12,4 Q13,24 11,46 Q0,50 -11,46 Q-13,24 -12,4 Z', u('pearl'), 2.4) +
    sh('M-12,18 L12,18 L11,28 L-11,28 Z', u('joint'), 1.6) + ln('M0,4 L0,14', '#7ff7ff', 1.4, 0.8);
  const hand = FIST(u('joint'), '#7ff7ff');
  const thigh =
    `<path d="M-20,-6 Q0,-10 20,-6 L22,28 Q24,52 21,70 Q0,74 -21,70 Q-24,52 -22,28 Z" fill="${u('pearl')}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>` +
    `<rect x="-14" y="-6" width="28" height="12" rx="5" fill="${u('joint')}" stroke="${INK}" stroke-width="1.8"/>` + ln('M-18,30 L18,30 M-18,48 L18,48', '#5a6375', 1.4, 0.8);
  const shin =
    `<path d="M-15,-11 Q0,-14 15,-11 L15,12 Q14,24 14,38 L-14,38 Q-14,24 -15,12 Z" fill="${u('joint')}" stroke="${INK}" stroke-width="2.2"/>` +
    KNEE(u('joint')) + BOOT(u('pearl'), '#7ff7ff', '#0d1018');

  return { defs, torso, upperArm, forearm, hand, thigh, shin };
}

const BUILDERS = { stone, bronze, medieval, steam, cyber, ai };
export const OUTFIT_IDS = Object.keys(BUILDERS);
export function outfit(id, prefix = 'o') {
  const build = BUILDERS[id];
  if (!build) throw new Error(`Unknown outfit id: ${id}`);
  const o = build(prefix);
  const g = gear(id, prefix + '-gear');
  return { defs: o.defs + g.defs, back: g.back, torso: o.torso, upperArm: o.upperArm, forearm: o.forearm,
    hand: o.hand, thigh: o.thigh, shin: o.shin, weapon: g.weapon, offhand: g.offhand, fx: g.fx };
}
