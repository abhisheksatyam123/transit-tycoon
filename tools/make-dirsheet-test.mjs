// usage: bun tools/make-dirsheet-test.mjs
// Generates assets/painted/test/dirsheet_test.png — a canonical 8x8 directional
// sheet (512x512, 64x64 cells): row r = screen direction index r (0 N .. 7 NW),
// column c = walk frame 0..7. Each cell shows a small figure at pivot [32,54],
// a big arrow pointing in the row's screen direction, and the frame number.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const OUT = resolve('assets/painted/test/dirsheet_test.png');
const CELL = 64;
const GRID = 8;
const SIZE = CELL * GRID; // 512

// Screen direction vectors (N = up, clockwise).
const DIR_DEG = [0, 45, 90, 135, 180, 225, 270, 315];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cellSvg(row, col) {
  const deg = DIR_DEG[row];
  const hue = Math.round((row * 360) / 8);
  const tunic = `hsl(${hue} 72% 46%)`;
  const tunicDark = `hsl(${hue} 72% 30%)`;
  const cx = CELL / 2;
  const cy = CELL / 2;
  const swing = Math.sin((col / GRID) * Math.PI * 2) * 2.2;
  const armSwing = -swing * 0.8;
  const bob = Math.cos((col / GRID) * Math.PI * 4) * 0.6;

  return `
  <g transform="translate(${col * CELL} ${row * CELL})">
    <!-- small figure standing on pivot [32,54] -->
    <g transform="translate(0 ${bob.toFixed(2)})">
      <circle cx="${cx}" cy="34.5" r="4.3" fill="#e8c39e" stroke="#2a1a10" stroke-width="1"/>
      <path d="M ${cx - 4.3} 33.5 Q ${cx} 28.5 ${cx + 4.3} 33.5" fill="#4a2c17"/>
      <rect x="${cx - 3.8}" y="39" width="7.6" height="10.5" rx="2" fill="${tunic}" stroke="#2a1a10" stroke-width="0.8"/>
      <line x1="${cx - 3}" y1="41" x2="${cx - 6.5}" y2="${44 + armSwing}" stroke="${tunicDark}" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="${cx + 3}" y1="41" x2="${cx + 6.5}" y2="${44 - armSwing}" stroke="${tunic}" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="${cx - 1.8}" y1="49" x2="${cx - 2.2 + swing}" y2="54" stroke="#3a2a1c" stroke-width="2.1" stroke-linecap="round"/>
      <line x1="${cx + 1.8}" y1="49" x2="${cx + 2.2 - swing}" y2="54" stroke="#3a2a1c" stroke-width="2.1" stroke-linecap="round"/>
    </g>
    <!-- big screen-direction arrow -->
    <g transform="translate(${cx} 19) rotate(${deg})">
      <line x1="0" y1="8" x2="0" y2="-4" stroke="#111827" stroke-width="6" stroke-linecap="round"/>
      <polygon points="0,-14 -6.5,-4.5 6.5,-4.5" fill="#111827"/>
      <line x1="0" y1="8" x2="0" y2="-5" stroke="hsl(${hue} 90% 62%)" stroke-width="3" stroke-linecap="round"/>
      <polygon points="0,-13 -5.2,-4.8 5.2,-4.8" fill="hsl(${hue} 90% 62%)"/>
    </g>
    <!-- frame number -->
    <text x="4" y="12" font-family="sans-serif" font-size="10" font-weight="700"
      fill="#ffffff" stroke="#111827" stroke-width="2.4" paint-order="stroke">${esc(col)}</text>
  </g>`;
}

function buildSvg() {
  let body = '';
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) body += cellSvg(r, c);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`;
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const svg = buildSvg();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;}svg{display:block;}</style></head><body>${svg}</body></html>`
    );
    await page.screenshot({ path: OUT, omitBackground: true, clip: { x: 0, y: 0, width: SIZE, height: SIZE } });
  } finally {
    await browser.close();
  }
  console.log('wrote', OUT, `${SIZE}x${SIZE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
