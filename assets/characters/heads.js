// Illustrated chibi heroine heads (C1 rev2). head(id, prefix) -> {defs, back, front}
// Local coords: head centre (0,0), chin y=50. Eyes in <g data-eyes> (rig scales y about y=10).
// Slight 3/4 turn toward viewer's left: features shifted left 5; ear visible on the right.
const INK = '#322737';
const OUT = 2.4;
const IN = 1.4;
const FX = -5;
const FACE_D = 'M0,-44 C42,-44 52,-16 50,8 C48,30 30,46 10,50 C0,53 -10,53 -20,50 C-38,44 -48,30 -50,8 C-52,-16 -42,-44 0,-44Z';

const lin = (id, stops, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`;
const rad = (id, stops, cx = 0.4, cy = 0.35, r = 0.75) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</radialGradient>`;
const mir = (s) => `<g transform="scale(-1 1)">${s}</g>`;
const bez = (x0, y0, cx, cy, x1, y1, t) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1];
const arc = (x0, y0, cx, cy, x1, y1, n) => Array.from({ length: n }, (_, i) => bez(x0, y0, cx, cy, x1, y1, i / (n - 1)));
const f = (n) => n.toFixed(1);
const dots = (pts, r, fill, stroke) => pts.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="0.8"/>`).join('');
const feather = (b, t, w, bend = 0.5) => {
  const dx = t[0] - b[0], dy = t[1] - b[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
  const mx = b[0] + dx * 0.5, my = b[1] + dy * 0.5;
  const p1 = [b[0] + nx * w * 0.5, b[1] + ny * w * 0.5], p2 = [b[0] - nx * w * 0.5, b[1] - ny * w * 0.5];
  const c1 = [mx + nx * w * bend, my + ny * w * bend], c2 = [mx - nx * w * 0.25, my - ny * w * 0.25];
  return `M${f(p1[0])},${f(p1[1])} Q${f(c1[0])},${f(c1[1])} ${t[0]},${t[1]} Q${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}Z`;
};
const pathAttrs = (d, fill, sw = IN) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round"/>`;

function faceBase(p, s, ear = true) {
  const defs = rad(`${p}-skin`, [[0, s.hi], [0.6, s.base], [1, s.lo]], 0.38, 0.32, 0.8) +
    rad(`${p}-blush`, [[0, '#ff6e66', 0.32], [1, '#ff6e66', 0]]) +
    rad(`${p}-hl`, [[0, '#ffffff', 0.3], [1, '#ffffff', 0]]) +
    rad(`${p}-chin`, [[0, s.lo, 0.42], [1, s.lo, 0]], 0.5, 0.5, 0.5) +
    `<clipPath id="${p}-face"><path d="${FACE_D}"/></clipPath>`;
  const earSvg = ear ? `
<g>
  <path d="M46,-4 C58,-10 64,6 60,20 C58,28 50,30 46,24Z" fill="${s.base}" stroke="${INK}" stroke-width="${IN}"/>
  <path d="M50,-1 C56,2 57,10 54,16" fill="none" stroke="${s.lo}" stroke-width="2" stroke-linecap="round"/>
</g>` : '';
  const svg = `
${earSvg}
<path d="${FACE_D}" fill="url(#${p}-skin)"/>
<g clip-path="url(#${p}-face)">
  <ellipse cx="34" cy="0" rx="30" ry="60" fill="${s.lo}" opacity=".22"/>
  <ellipse cx="-4" cy="46" rx="30" ry="12" fill="url(#${p}-chin)"/>
  <ellipse cx="-30" cy="24" rx="14" ry="9" fill="url(#${p}-blush)"/>
  <ellipse cx="24" cy="24" rx="12" ry="8" fill="url(#${p}-blush)" opacity=".7"/>
  <ellipse cx="-32" cy="-6" rx="8" ry="14" fill="url(#${p}-hl)"/>
</g>
<path d="${FACE_D}" fill="none" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M${FX - 1},13 Q${FX + 3},20 ${FX - 1},23" fill="none" stroke="${INK}" stroke-width="${IN}" stroke-linecap="round" opacity=".55"/>
<path d="M${FX - 7},31 Q${FX},38 ${FX + 7},31 Q${FX},34.5 ${FX - 7},31Z" fill="#c95a62" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>`;
  return { defs, svg };
}

function eyesAlmond(p, pal) {
  const L = FX - 18, R = FX + 19;
  const shape = (cx) => `M${cx - 11},8 C${cx - 7},-7 ${cx + 7},-7 ${cx + 11},8 C${cx + 7},19 ${cx - 7},19 ${cx - 11},8Z`;
  const eyeOne = (cx, k) => {
    const s = cx < 0 ? -1 : 1;
    const o = cx + s * 11;
    return `
<path d="${shape(cx)}" fill="url(#${p}-ewhite)"/>
<g clip-path="url(#${p}-ec${k})">
  <circle cx="${cx}" cy="8.5" r="8" fill="url(#${p}-iris)"/>
  <circle cx="${cx}" cy="8.5" r="8" fill="none" stroke="${pal.dark}" stroke-width="1.6"/>
  <circle cx="${cx}" cy="8.5" r="4.4" fill="#0d0912"/>
  <ellipse cx="${cx + 2.5}" cy="13" rx="3" ry="1.8" fill="${pal.hi}" opacity=".55"/>
  <rect x="${cx - 12}" y="-5" width="24" height="7" fill="${INK}" opacity=".26"/>
  <circle cx="${cx - 2.8}" cy="3.8" r="2.6" fill="#fff"/>
  <circle cx="${cx + 3.4}" cy="12" r="1.1" fill="#fff" opacity=".9"/>
</g>
<path d="M${cx - 11},8 C${cx - 7},-7 ${cx + 7},-7 ${cx + 11},8" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
<path d="M${cx - 11},8 C${cx - 7},19 ${cx + 7},19 ${cx + 11},8" fill="none" stroke="${INK}" stroke-width="1.1" opacity=".6"/>
<path d="M${o - s},7 Q${o + s * 2},2 ${o + s * 4.5},-1 Q${o + s * 2},3 ${o + s},12Z" fill="${INK}"/>`;
  };
  const defs = `
<clipPath id="${p}-ecL"><path d="${shape(L)}"/></clipPath>
<clipPath id="${p}-ecR"><path d="${shape(R)}"/></clipPath>
${rad(`${p}-ewhite`, [[0, '#ffffff'], [1, '#e6e0ee']], 0.5, 0.5, 0.7)}
${rad(`${p}-iris`, [[0, pal.hi], [0.4, pal.iris], [0.85, pal.dark], [1, '#0d0912']], 0.5, 0.4, 0.65)}`;
  return { defs, svg: `<g data-eyes="">${eyeOne(L, 'L')}${eyeOne(R, 'R')}</g>` };
}

const brows = (c) => `
<path d="M${FX - 33},-15 Q${FX - 20},-15 ${FX - 8},-9" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/>
<path d="M${FX + 4},-9 Q${FX + 16},-15 ${FX + 29},-16" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`;

function standard(p, o) {
  const base = faceBase(p, o.skin, o.ear !== false);
  const eyes = eyesAlmond(p, o.pal);
  return {
    defs: base.defs + eyes.defs + (o.defs || ''),
    back: o.back || '',
    front: base.svg + brows(o.brow) + eyes.svg + (o.under || '') + (o.front || ''),
  };
}

function stone(p) {
  const H = '#4a2b1a', HL = '#8a5532', HD = '#2a1608', BONE = '#efe2c4';
  const beads = dots(arc(-46, -32, 2, -44, 50, -30, 9), 2.6, '#fff8e8', INK);
  const lockL = 'M-40,-30 C-66,-10 -80,16 -72,44 C-66,60 -78,78 -70,106 C-60,92 -56,76 -56,62 C-50,82 -48,96 -40,110 C-34,90 -40,70 -40,56 C-32,30 -34,6 -34,-18Z';
  const lobe = (cx, cy, r, th) => {
    const ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux;
    const tx = cx + ux * r * 2.1, ty = cy + uy * r * 2.1;
    const A = [cx + nx * r * 1.15, cy + ny * r * 1.15], B = [cx - nx * r * 1.15, cy - ny * r * 1.15];
    const K = [cx - ux * r * 1.1, cy - uy * r * 1.1];
    return `<path d="M${f(tx)},${f(ty)} Q${f(A[0])},${f(A[1])} ${f(K[0])},${f(K[1])} Q${f(B[0])},${f(B[1])} ${f(tx)},${f(ty)}Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>` +
      `<path d="M${f(cx + nx * r * 0.5)},${f(cy + ny * r * 0.5)} Q${f(cx + ux * r * 0.4)},${f(cy + uy * r * 0.4)} ${f(cx + ux * r * 0.7)},${f(cy + uy * r * 0.7)}" fill="none" stroke="${HL}" stroke-width="2" stroke-linecap="round"/>`;
  };
  const lobes = [[-34, -46, -30], [-12, -55, -10], [10, -55, 10], [32, -46, 30]].map(([x, y, t]) => lobe(x, y, 11, t * Math.PI / 180)).join('');
  const plumes = [feather([46, -34], [98, -46], 9, 0.45), feather([46, -30], [94, -32], 7, -0.4), feather([46, -26], [86, -14], 6, 0.4)];
  return standard(p, {
    skin: { base: '#bd754f', hi: '#e0a07a', lo: '#7d4128' },
    brow: H, pal: { iris: '#f2a93b', dark: '#7a4316', hi: '#ffe6a6' },
    defs: lin(`${p}-hair`, [[0, HL], [0.5, H], [1, HD]], 0.2, 1) +
      lin(`${p}-ivory`, [[0, '#fffaf0'], [0.6, '#eadbb8'], [1, '#b9a57c']], 1, 0.3),
    back: `
<path d="${lockL}" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
${mir(`<path d="${lockL}" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>`)}
<path d="M-58,-10 C-66,-66 60,-72 58,-10 C48,-40 -48,-42 -58,-10Z" fill="${H}" stroke="${INK}" stroke-width="${OUT}"/>
<path d="M-56,-10 C-44,-56 30,-70 60,-18" fill="none" stroke="${HL}" stroke-width="8" stroke-linecap="round" stroke-dasharray="7 3"/>
<path d="M-50,-2 C-40,-44 34,-58 58,-6" fill="none" stroke="${HD}" stroke-width="5" stroke-linecap="round" stroke-dasharray="6 3"/>
<path d="M-66,4 C-76,40 -70,74 -62,98" fill="none" stroke="${HL}" stroke-width="6" stroke-linecap="round" stroke-dasharray="6 3" opacity=".8"/>`,
    front: `
<path d="M-52,6 C-58,-50 -20,-62 6,-60 C42,-58 58,-34 52,6 C46,-14 30,-26 4,-30 C-14,-26 -36,-16 -52,6Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-40,-42 C-20,-56 14,-56 36,-42" fill="none" stroke="${HL}" stroke-width="3.5" stroke-linecap="round"/>
<path d="M-34,-32 C-12,-44 18,-44 40,-30" fill="none" stroke="${HD}" stroke-width="2" stroke-linecap="round"/>
<path d="M-46,-10 C-50,0 -50,8 -46,14 C-44,6 -40,-2 -34,-10Z" fill="${H}" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M44,-10 C50,6 50,20 44,30 C42,18 40,6 38,-10Z" fill="${H}" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-42,-20 C-46,-8 -44,2 -40,8 C-38,0 -34,-8 -30,-16Z" fill="${HL}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round" opacity=".9"/>
<path d="M-46,-32 Q2,-44 50,-30" fill="none" stroke="${BONE}" stroke-width="5.5" stroke-linecap="round"/>
<path d="M-46,-32 Q2,-44 50,-30" fill="none" stroke="${INK}" stroke-width="0.9" opacity=".6"/>
${lobes}
${beads}
<path d="${plumes[0]}" fill="url(#${p}-ivory)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="${plumes[1]}" fill="url(#${p}-ivory)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="${plumes[2]}" fill="url(#${p}-ivory)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M50,-36 L92,-45 M50,-30 L88,-32" fill="none" stroke="${INK}" stroke-width="0.9" opacity=".5"/>`,
  });
}

function bronze(p) {
  const hair = '#6b3f22', CX = 0, CY = -40, RX = 80, RY = 58;
  const pt = (a, k = 1) => [CX + RX * k * Math.cos(a), CY + RY * k * Math.sin(a)];
  const d2r = Math.PI / 180;
  const a0 = -92 * d2r, a1 = 60 * d2r, N = 10;
  let fan = '';
  for (let i = 0; i < N; i++) {
    const aa = a0 + (a1 - a0) * i / N, ab = a0 + (a1 - a0) * (i + 1) / N, am = (aa + ab) / 2;
    const ib = pt(aa, 0.22), oa = pt(aa), ob = pt(ab), tip = pt(am, 1.1), ii = pt(ab, 0.22);
    fan += `<path d="M${f(ib[0])},${f(ib[1])} L${f(oa[0])},${f(oa[1])} L${f(tip[0])},${f(tip[1])} L${f(ob[0])},${f(ob[1])} L${f(ii[0])},${f(ii[1])}Z" fill="${i % 2 ? '#e4502a' : '#b82a1a'}" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>`;
    fan += `<path d="M${f(oa[0])},${f(oa[1])} L${f(tip[0])},${f(tip[1])}" stroke="#ff9a6a" stroke-width="1" opacity=".6"/>`;
  }
  const brass = '#e8b64c';
  return standard(p, {
    skin: { base: '#df9864', hi: '#f6c596', lo: '#a4663c' },
    brow: '#4a2a18', pal: { iris: '#4fc27a', dark: '#1f6e3e', hi: '#c9f5d2' },
    defs: lin(`${p}-hair`, [[0, '#8a5530'], [0.5, hair], [1, '#4a2a15']]) +
      lin(`${p}-gold`, [[0, '#fff3b0'], [0.45, brass], [0.8, '#9a6420'], [1, '#5c3a10']], 0.3, 1),
    back: `
<path d="M-52,-26 C-66,20 -62,70 -48,104 L48,104 C62,70 66,20 52,-26Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<g data-crest="">${fan}</g>`,
    front: `
<path d="M-58,-4 C-62,-66 -26,-80 0,-80 C26,-80 62,-66 58,-4 C46,-16 -46,-16 -58,-4Z" fill="url(#${p}-gold)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-50,-44 Q0,-58 50,-44" fill="none" stroke="#7a4a14" stroke-width="6" stroke-linecap="round"/>
<path d="M-50,-46 Q0,-60 50,-46" fill="none" stroke="#ffe9a0" stroke-width="1.8" stroke-linecap="round"/>
${dots([-40,-30,-20,-10,0,10,20,30,40].map((x) => [x, -52 + Math.abs(x + 5) * 0.06]), 1.6, '#7a4e16', '#ffe9a0')}
<path d="M-48,-22 C-32,-34 -16,-30 -6,-22 C4,-30 24,-34 48,-22 L42,-11 C20,-17 -20,-17 -42,-11Z" fill="url(#${p}-gold)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-38,-22 Q-24,-29 -12,-22 M2,-22 Q16,-29 30,-22" fill="none" stroke="#7a4a14" stroke-width="1.1"/>
<path d="M-40,-18 Q-4,-14 40,-18" fill="none" stroke="#fff6cf" stroke-width="1.2" opacity=".8"/>
<path d="M-44,-14 C-46,-6 -42,-2 -38,0 C-36,-6 -30,-10 -26,-12Z" fill="#6b3f22" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-16,-16 C-18,-10 -15,-6 -13,-4 C-9,-10 -6,-14 -4,-16Z" fill="#6b3f22" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M18,-16 C20,-10 22,-6 24,-4 C27,-8 29,-12 28,-16Z" fill="#7a4a2a" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
${mir(`<path d="M-56,-4 C-60,18 -54,36 -40,42 C-38,28 -40,12 -40,-4Z" fill="url(#${p}-gold)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/><circle cx="-50" cy="12" r="2" fill="#7a4e16"/><circle cx="-46" cy="26" r="2" fill="#7a4e16"/>`)}`,
  });
}

function medieval(p) {
  const silver = '#9fd1f2';
  const specs = [[-40, -40, -76, -108], [-42, -36, -78, -88], [-44, -32, -74, -68], [-46, -28, -66, -50]];
  const wing = specs.map(([bx, by, tx, ty], i) =>
    `<path d="${feather([bx, by], [tx, ty], 18 - i * 2, 0.6)}" fill="url(#${p}-wing)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>`).join('');
  return standard(p, {
    skin: { base: '#f3bb93', hi: '#ffdcc0', lo: '#c98a66' },
    brow: '#8a6a3c', pal: { iris: '#3fe0d2', dark: '#136e6a', hi: '#d8fff8' },
    defs: lin(`${p}-helm`, [[0, '#f4fbff'], [0.35, silver], [0.8, '#4f7fb0'], [1, '#2a4a72']]) +
      lin(`${p}-wing`, [[0, '#f4fbff'], [0.5, '#9fc8e6'], [1, '#3a6a9a']], 0.4, 1) +
      lin(`${p}-hairm`, [[0, '#f0c878'], [1, '#b07a30']]),
    back: `
<path d="M-44,-20 C-52,20 -48,48 -40,62 L40,62 C48,48 52,20 44,-20Z" fill="url(#${p}-hairm)" stroke="${INK}" stroke-width="${OUT}"/>
<g data-wings="">${wing}${mir(wing)}</g>`,
    front: `
<path d="M-56,-2 C-60,-62 -26,-82 0,-82 C26,-82 60,-62 56,-2 C44,-14 -44,-14 -56,-2Z" fill="url(#${p}-helm)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-50,-40 C-40,-64 40,-64 50,-40 L46,-24 C30,-30 -30,-30 -46,-24Z" fill="url(#${p}-helm)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-44,-56 Q0,-72 44,-56 M-46,-50 Q0,-65 46,-50" fill="none" stroke="#2a4a72" stroke-width="1.6" opacity=".7"/>
${[-33.5, -24, -14.5, -5, 4.5, 14, 23.5].map((x) => `<rect x="${x - 2.8}" y="${(-32 + 0.012 * (x + 5) ** 2).toFixed(1)}" width="5.6" height="18" rx="2.8" fill="#0d1624" stroke="#9fc8e6" stroke-width="0.8"/>`).join('')}
<path d="M0,-82 C-3,-66 -4,-48 -4,-30" fill="none" stroke="#4f7fb0" stroke-width="3.4" stroke-linecap="round" opacity=".8"/>
<path d="M0,-82 C-3,-66 -4,-48 -4,-30" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>
<path d="M-40,-62 C-20,-70 10,-72 36,-66" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity=".8"/>
<path d="M-12,-26 L2,-26 L-5,12Z" fill="url(#${p}-helm)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-40,-22 Q0,-28 40,-22" fill="none" stroke="#2a4a72" stroke-width="2" opacity=".6"/>
${mir(`<path d="M-56,-2 C-58,20 -50,32 -36,38 C-38,26 -40,10 -42,-8Z" fill="url(#${p}-helm)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>`)}`,
  });
}

function steam(p) {
  const chest = '#8a4a28';
  return standard(p, {
    skin: { base: '#e6a073', hi: '#fbcca2', lo: '#b06c44' },
    brow: '#5a301a', pal: { iris: '#2fb5b0', dark: '#11605e', hi: '#c8fff6' },
    defs: lin(`${p}-bob`, [[0, '#b06a3a'], [0.5, chest], [1, '#5a2c16']]) +
      lin(`${p}-leather`, [[0, '#b97c46'], [0.6, '#7a4a26'], [1, '#4a2812']]) +
      lin(`${p}-brass`, [[0, '#fff0b0'], [0.5, '#e0a840'], [1, '#7a4a12']]) +
      rad(`${p}-lens`, [[0, '#b8fff4'], [0.35, '#2ad0e0'], [0.7, '#1b6fc8'], [1, '#0b2a6a']], 0.4, 0.35, 0.7),
    back: `
<path d="M-56,-22 C-68,18 -62,48 -50,60 L50,60 C62,48 68,18 56,-22 C40,-62 -40,-62 -56,-22Z" fill="url(#${p}-bob)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>`,
    front: `
<path d="M-52,-8 C-58,18 -52,38 -46,52 C-44,30 -44,12 -38,-6Z" fill="url(#${p}-bob)" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-34,-22 C-30,-14 -28,-8 -27,-4 C-24,-10 -18,-16 -14,-20Z" fill="#8a4a28" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/>
<path d="M-56,-10 C-60,-64 -26,-74 0,-74 C26,-74 60,-64 56,-10 C46,-22 -46,-22 -56,-10Z" fill="url(#${p}-leather)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-54,-12 Q0,-30 54,-12" fill="none" stroke="#e8b878" stroke-width="1.2" stroke-dasharray="3 3"/>
<path d="M-40,-58 Q0,-70 40,-58" fill="none" stroke="#e8b878" stroke-width="1" stroke-dasharray="3 3" opacity=".8"/>
${mir(`<path d="M-56,-12 C-66,4 -62,30 -50,38 C-44,24 -44,6 -46,-10Z" fill="#6a3a1c" stroke="${INK}" stroke-width="${IN}" stroke-linejoin="round"/><path d="M-60,-4 C-58,12 -56,24 -50,34" fill="none" stroke="#e8b878" stroke-width="1" stroke-dasharray="2.5 2.5"/><circle cx="-52" cy="8" r="3.2" fill="url(#${p}-brass)" stroke="${INK}" stroke-width="0.8"/>`)}
<path d="M-56,-34 Q0,-48 56,-34" fill="none" stroke="#3e2210" stroke-width="5" stroke-linecap="round"/>
<circle cx="-42" cy="-37" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/><circle cx="-30" cy="-39" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/><circle cx="-18" cy="-40" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/><circle cx="18" cy="-40" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/><circle cx="30" cy="-39" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/><circle cx="42" cy="-37" r="1.8" fill="#fff0b0" stroke="#7a4a12" stroke-width="0.8"/>
<path d="M-20,-48 L20,-48" stroke="#7a4a12" stroke-width="5"/>
<g data-goggles="">
  <circle cx="-22" cy="-48" r="14" fill="url(#${p}-lens)" stroke="url(#${p}-brass)" stroke-width="4"/>
  <circle cx="22" cy="-48" r="14" fill="url(#${p}-lens)" stroke="url(#${p}-brass)" stroke-width="4"/>
  <circle cx="-22" cy="-48" r="10.5" fill="none" stroke="#fff0b0" stroke-width="1.4" opacity=".9"/><circle cx="22" cy="-48" r="10.5" fill="none" stroke="#fff0b0" stroke-width="1.4" opacity=".9"/>
<path d="M-30,-56 L-18,-42" stroke="#bfeaff" stroke-width="2.6" stroke-linecap="round" opacity=".6"/><path d="M-26,-60 L-21,-54" stroke="#e8f8ff" stroke-width="1.6" stroke-linecap="round" opacity=".7"/><path d="M14,-56 L26,-42" stroke="#bfeaff" stroke-width="2.6" stroke-linecap="round" opacity=".6"/><path d="M18,-60 L23,-54" stroke="#e8f8ff" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>
<path d="M-30,-54 Q-24,-60 -16,-56" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".85"/>
  <path d="M14,-56 Q20,-60 28,-56" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".85"/>
</g>`,
  });
}

function cyber(p) {
  const navy = '#1b2446';
  return standard(p, {
    skin: { base: '#efb484', hi: '#ffd8b4', lo: '#b87a52' },
    brow: '#1a1e34', pal: { iris: '#4ad8ff', dark: '#1b5d80', hi: '#d8fbff' },
    defs: lin(`${p}-hair`, [[0, '#3a4a86'], [0.4, navy], [1, '#0a0e20']]) +
      lin(`${p}-visor`, [[0, '#8ff6ff', 0.75], [0.5, '#2ad8f0', 0.45], [1, '#0a6080', 0.6]]),
    back: `
<path d="M-12,-62 C-48,-100 -98,-72 -90,-18 C-84,20 -76,48 -90,92 C-78,100 -68,96 -64,86 C-58,52 -60,18 -50,-10 C-40,-34 -26,-44 -6,-48Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-70,-64 C-82,-30 -82,0 -76,30 M-60,-30 C-68,-6 -70,22 -66,60" fill="none" stroke="#5ef0ff" stroke-width="1.2" opacity=".6" stroke-linecap="round"/>
<path d="M-60,-60 C-84,-30 -84,20 -72,58" fill="none" stroke="#3d5090" stroke-width="5" stroke-linecap="round" opacity=".8"/>
<path d="M-68,-40 C-82,0 -80,40 -76,70" fill="none" stroke="#5ef0ff" stroke-width="1.6" stroke-linecap="round" opacity=".5"/>
<path d="M-50,-14 C-62,20 -62,50 -68,76" fill="none" stroke="#0a0e20" stroke-width="3" stroke-linecap="round" opacity=".7"/>
<path d="M-12,-62 C-30,-84 -52,-84 -60,-76" fill="none" stroke="#2e3e74" stroke-width="5" stroke-linecap="round"/>`,
    front: `
<path d="M-52,4 C-56,-54 -20,-66 6,-62 C44,-58 58,-30 52,4 C46,-18 30,-30 8,-34 C-14,-30 -40,-20 -52,4Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-24,-50 C-6,-58 18,-56 34,-44" fill="none" stroke="#5a6cb0" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>
<rect x="44" y="-6" width="12" height="20" rx="5" fill="#222a40" stroke="${INK}" stroke-width="${IN}"/>
<circle cx="50" cy="0" r="2" fill="#5ef0ff"/>
<path d="M40,-12 C58,-6 62,14 56,30 C54,20 50,12 42,8 C40,2 38,-4 40,-12Z" fill="url(#${p}-hair)" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
<path d="M46,-6 C52,4 52,14 48,22" fill="none" stroke="#5a6cb0" stroke-width="1.2" stroke-linecap="round"/>
<path d="M-52,-10 C-30,-18 30,-18 52,-10 C54,4 46,14 30,18 C10,21 -10,21 -30,18 C-46,14 -54,4 -52,-10Z" fill="url(#${p}-visor)" stroke="#5ef0ff" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M-36,-4 C-20,-10 -8,-8 0,-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".6"/>`,
  });
}

function ai(p) {
  const eyeCore = '#55f4ff';
  return {
    defs: lin(`${p}-pearl`, [[0, '#ffffff'], [0.45, '#d8e0ec'], [0.8, '#bcc9e8'], [1, '#f4eaff']]) +
      lin(`${p}-plate`, [[0, '#3a4456'], [0.5, '#1a202c'], [1, '#080b12']]) +
      rad(`${p}-ear`, [[0, '#ffffff'], [0.6, '#b8c6dc'], [1, '#6a7a94']], 0.4, 0.35, 0.7) +
      rad(`${p}-glow`, [[0, '#ffffff'], [0.4, eyeCore], [1, '#0a6a8a']], 0.5, 0.5, 0.6),
    back: `
<ellipse cx="0" cy="62" rx="50" ry="8" fill="#55f4ff" opacity=".35"/><ellipse cx="0" cy="60" rx="34" ry="4" fill="#9ff8ff" opacity=".5"/>
<path d="M-58,-16 C-62,-70 62,-70 58,-16 L56,44 C40,58 -40,58 -56,44Z" fill="#2a3140" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>`,
    front: `
<path d="M0,-70 C50,-70 60,-34 58,6 C56,36 38,54 0,56 C-38,54 -56,36 -58,6 C-60,-34 -50,-70 0,-70Z" fill="url(#${p}-pearl)" stroke="${INK}" stroke-width="${OUT}" stroke-linejoin="round"/>
<path d="M-54,-14 C-40,-30 -36,-50 -20,-66 M54,-14 C40,-30 36,-50 20,-66 M-56,12 C-44,2 -40,-12 -42,-30 M56,12 C44,2 40,-12 42,-30" fill="none" stroke="#8a96ac" stroke-width="1.2" opacity=".7"/>
<path d="M-52,-30 C-44,-44 -30,-50 -22,-48 C-30,-38 -40,-30 -52,-30Z M30,-50 C40,-44 48,-34 50,-24 C42,-30 34,-38 30,-50Z" fill="#7fd8ff" opacity=".45"/>
<path d="M-34,-56 C-22,-62 -10,-62 -4,-56" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".9"/>
<path d="M-42,-18 C-42,-32 42,-32 42,-18 L40,20 C32,44 16,50 0,50 C-16,50 -32,44 -40,20Z" fill="url(#${p}-plate)" stroke="#9aa6bc" stroke-width="${IN}" stroke-linejoin="round"/>
<path d="M-18,44 C-8,50 8,50 18,44 L14,53 C6,57 -6,57 -14,53Z" fill="#0c1018" stroke="#9aa6bc" stroke-width="1"/>
<path d="M-46,-22 L0,-14 L46,-22" fill="none" stroke="#c8d2e4" stroke-width="2.4" stroke-linejoin="round"/>
<g>
  <ellipse cx="-50" cy="12" rx="10" ry="12" fill="url(#${p}-ear)" stroke="${INK}" stroke-width="${IN}"/>
  <circle cx="-50" cy="12" r="5" fill="#1a202c" stroke="#9aa6bc" stroke-width="1"/>
  <circle cx="-50" cy="12" r="2" fill="${eyeCore}"/>
  <ellipse cx="50" cy="12" rx="10" ry="12" fill="url(#${p}-ear)" stroke="${INK}" stroke-width="${IN}"/>
  <circle cx="50" cy="12" r="5" fill="#1a202c" stroke="#9aa6bc" stroke-width="1"/>
  <circle cx="50" cy="12" r="2" fill="${eyeCore}"/><circle cx="44" cy="6" r="1.1" fill="#55f4ff"/><circle cx="56" cy="6" r="1.1" fill="#55f4ff"/><circle cx="44" cy="18" r="1.1" fill="#55f4ff"/><circle cx="56" cy="18" r="1.1" fill="#55f4ff"/><circle cx="-44" cy="6" r="1.1" fill="#55f4ff"/><circle cx="-56" cy="6" r="1.1" fill="#55f4ff"/><circle cx="-44" cy="18" r="1.1" fill="#55f4ff"/><circle cx="-56" cy="18" r="1.1" fill="#55f4ff"/>
</g>
<g data-eyes="">
  <path d="M-32,4 L-8,7 L-10,13 L-30,10Z" fill="${eyeCore}" opacity=".3" stroke="${eyeCore}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M-32,4 L-8,7 L-10,13 L-30,10Z" fill="url(#${p}-glow)" stroke="${eyeCore}" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M32,4 L8,7 L10,13 L30,10Z" fill="${eyeCore}" opacity=".3" stroke="${eyeCore}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M32,4 L8,7 L10,13 L30,10Z" fill="url(#${p}-glow)" stroke="${eyeCore}" stroke-width="1.2" stroke-linejoin="round"/>
</g>`,
  };
}

const BUILDERS = { stone, bronze, medieval, steam, cyber, ai };

export function head(id, prefix) {
  const b = BUILDERS[id];
  if (!b) throw new Error(`heads.js: unknown head id "${id}"`);
  return b(String(prefix));
}
