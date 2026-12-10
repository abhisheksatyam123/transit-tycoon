/** Road tile builder: lane-width carriageway, town kerbs/sidewalks, markings, rounded corners, junction plates, zebra, one-way arrows, tram rails. */
import { toLinear, ROAD_COLORS } from '../colors.js';
import { visualLanes, carriageHalfWidth, isPavedRoad } from '../../config/roadTypes.js';
import { TileCtx, DX, DY } from './geom.js';
import type { TileLike } from '../types.js';

export const E_ROAD = 0.03, E_MARK = 0.06, E_TRAM = 0.08;
export const SIDEWALK = toLinear('#b4b0a6'), KERB = toLinear('#d0cdc4'), WHITE = toLinear('#e6e6e0'), YELLOW = toLinear('#d9b83a'), STEEL = toLinear('#7b7f86'), ARROW = toLinear('#f0f0ea');
export const SW = 0.05, KW = 0.012, BITS = [1, 2, 4, 8];
export const armsOf = (m: number): number[] => { const o: number[] = []; for (let d = 0; d < 4; d++) if (m & BITS[d]) o.push(d); return o; };

/** Arc frame of a 2-arm bend: corner point + unit vectors; theta 0 = midpoint of arm a, pi/2 = midpoint of arm b. */
export function bend(x: number, y: number, a: number, b: number): { ox: number; oy: number; bx: number; by: number; cx: number; cy: number } {
  return { ox: x + 0.5 * (DX[a] + DX[b]), oy: y + 0.5 * (DY[a] + DY[b]), bx: -DX[b], by: -DY[b], cx: -DX[a], cy: -DY[a] };
}

export function roadHW(t: TileLike): number { return carriageHalfWidth(visualLanes(t) || 2); }

/** Draw road bits `mask` of tile t on layer 'road' (mask may differ from t.road for bridge decks). */
export function buildRoad(c: TileCtx, t: TileLike, mask: number): void {
  const { tx: x, ty: y } = c;
  const surf = t.roadSurface || 'asphalt';
  const hw = roadHW(t), asphalt = surf === 'asphalt';
  const col = toLinear(ROAD_COLORS[surf] || ROAD_COLORS.asphalt);
  const paved = isPavedRoad(t) && asphalt;
  const sw = paved ? Math.min(0.5 - hw, SW + 0.02) : 0;
  const ar = armsOf(mask), n = ar.length;
  const lanes = visualLanes(t) || 2;
  const L = 'road';
  if (n === 0) return;
  const straight = n === 2 && (mask === 5 || mask === 10);
  if (n === 2 && !straight) {
    const f = bend(x, y, ar[0], ar[1]), h = Math.PI / 2;
    if (sw > 0) {
      c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 - hw - sw, 0.5 + hw + sw, 0, h, L, E_ROAD, SIDEWALK, 0.004);
      c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 - hw - sw, 0.5 - hw - sw + KW, 0, h, L, E_ROAD + 0.01, KERB, 0.006);
    }
    c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 - hw, 0.5 + hw, 0, h, L, E_ROAD + 0.01, col);
    if (asphalt && lanes >= 2) {
      const dash = lanes === 2;
      for (let i = 0; i < (dash ? 3 : 1); i++) {
        const t0 = dash ? (i * 2 + 0.5) * h / 6 : 0.02, t1 = dash ? (i * 2 + 1.5) * h / 6 : h - 0.02;
        c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 - 0.008, 0.5 + 0.008, t0, t1, L, E_MARK, lanes >= 4 ? YELLOW : WHITE);
      }
      if (lanes >= 3) for (const s of [-1, 1]) c.arc(f.ox, f.oy, f.bx, f.by, f.cx, f.cy, 0.5 + s * (hw - 0.02) - 0.005, 0.5 + s * (hw - 0.02) + 0.005, 0.02, h - 0.02, L, E_MARK, WHITE);
    }
  } else {
    const junction = n !== 2;
    const zebra = n >= 3 && paved && t.owner === 'town';
    if ((junction) && sw > 0) c.rect(x, y, 1, 0, 2 * (hw + sw), 2 * (hw + sw), L, E_ROAD, SIDEWALK, 0.004);
    for (const d of ar) {
      const ax = DX[d], ay = DY[d], px = -ay, py = ax;
      const clen = junction ? 0.5 - hw : 0.5, off = junction ? hw + clen / 2 : 0.25;
      const ccx = x + ax * off, ccy = y + ay * off;
      if (sw > 0) {
        c.rect(ccx, ccy, ax, ay, clen, 2 * (hw + sw), L, E_ROAD, SIDEWALK, 0.004);
        for (const s of [-1, 1]) c.rect(ccx + px * s * (hw + sw - KW / 2), ccy + py * s * (hw + sw - KW / 2), ax, ay, clen, KW, L, E_ROAD + 0.01, KERB, 0.006);
      }
      c.rect(ccx, ccy, ax, ay, clen, 2 * hw, L, E_ROAD + 0.01, col);
    }
    if (junction) c.rect(x, y, 1, 0, 2 * hw, 2 * hw, L, E_ROAD + 0.01, col);
    if (asphalt && lanes >= 2) {
      const first = ar[0];
      for (const d of ar) {
        const ax = DX[d], ay = DY[d], px = -ay, py = ax;
        const start = junction ? hw + 0.02 : 0, mid = (start + 0.5) / 2, len = 0.5 - start;
        if (lanes === 2) {
          if (junction) c.rect(x + ax * mid, y + ay * mid, ax, ay, 0.12, 0.014, L, E_MARK, WHITE);
          else if (d === first) for (const o of [-0.3, 0.05, 0.4]) c.rect(x + ax * o, y + ay * o, ax, ay, 0.12, 0.014, L, E_MARK, WHITE);
        } else {
          c.rect(x + ax * mid, y + ay * mid, ax, ay, len, 0.012, L, E_MARK, YELLOW);
          for (const s of [-1, 1]) {
            c.rect(x + ax * mid + px * s * (hw - 0.02), y + ay * mid + py * s * (hw - 0.02), ax, ay, len, 0.008, L, E_MARK, WHITE);
            if (lanes >= 4) c.rect(x + ax * mid + px * s * (hw / 2), y + ay * mid + py * s * (hw / 2), ax, ay, 0.1, 0.008, L, E_MARK, WHITE);
          }
        }
        if (zebra) for (let k = -4; k <= 4; k++) c.rect(x + ax * (hw + 0.045) + px * k * hw * 0.2, y + ay * (hw + 0.045) + py * k * hw * 0.2, ax, ay, 0.05, hw * 0.1, L, E_MARK, WHITE);
      }
    }
  }
  if (t.oneWay && straight && asphalt) {
    const s = t.oneWay === 1 ? 1 : -1, ax = mask === 10 ? s : 0, ay = mask === 5 ? s : 0, px = -ay, py = ax;
    const hh = Math.max(0.05, hw * 0.55);
    c.poly([[x + ax * 0.14, y + ay * 0.14], [x - ax * 0.06 + px * hh, y - ay * 0.06 + py * hh], [x - ax * 0.06 - px * hh, y - ay * 0.06 - py * hh]], L, E_MARK + 0.01, ARROW);
    c.rect(x - ax * 0.1, y - ay * 0.1, ax, ay, 0.12, 0.03, L, E_MARK + 0.01, ARROW);
  }
  if (t.tram) {
    for (const d of armsOf(Number(t.tram) & 15 || mask)) for (const o of [-0.04, 0.04]) {
      const ax = DX[d], ay = DY[d];
      c.rect(x + ax * 0.25 - ay * o, y + ay * 0.25 + ax * o, ax, ay, 0.5, 0.012, L, E_TRAM, STEEL);
    }
  }
}
