/** Bridges (timber/concrete/steel truss/suspension/tubular), tunnel portals, viaduct, aqueduct, grade-separated road decks. */
import { toLinear } from '../colors.js';
import { VSCALE } from '../projection.js';
import { visualLanes, carriageHalfWidth } from '../../config/roadTypes.js';
import { TileCtx, DX, DY, box, bar, sampleH, type V3 } from './geom.js';
import { armsOf } from './road.js';
import type { TileLike } from '../types.js';

// Mirrors js/renderer/sprites/bridgeVector.js (not imported: that module pulls in canvas/SVG code).
const RAIL_HALF = 0.12, ROAD_EDGE = 0.08, PYLON = 5.5, SAG = 0.8, ARCH = 4.5, TRUSS_H = 2.4, PARAPET_H = 1.0;
export const PIER_EVERY: Record<string, number> = { timber: 1, concrete: 2, steel: 3, suspension: 0, tubular: 3 };
const STYLE: Record<string, { depth: number; deck: string; side: string; pier: string; top: string }> = {
  timber: { depth: 0.55, deck: '#a77a4a', side: '#5b3a1e', pier: '#6b4423', top: '#8a5a2c' },
  concrete: { depth: 0.8, deck: '#c9ced5', side: '#8e969f', pier: '#cfd5dc', top: '#d3d9e0' },
  steel: { depth: 0.9, deck: '#64748b', side: '#2f3b4c', pier: '#4b5a6c', top: '#2b3645' },
  suspension: { depth: 0.35, deck: '#8b96a5', side: '#5f6b7a', pier: '#6b7689', top: '#e2e8f0' },
  tubular: { depth: 0.6, deck: '#b9c0c9', side: '#c3c9d1', pier: '#e2e8f0', top: '#e8edf3' },
};
export function bridgeFamily(type: unknown): string {
  if (!type) return 'concrete';
  const s = String(type);
  if (s === 'wooden') return 'timber';
  if (/^suspension_steel/.test(s)) return 'suspension';
  if (/^tubular/.test(s)) return 'tubular';
  if (/steel/.test(s) && /girder|cantilever/.test(s)) return 'steel';
  return 'concrete';
}
export const isRoadDeck = (t: TileLike): boolean => (t.overBridge ? t.overBridge === 'road' : (!t.rail && !!t.road));
export function deckMask(t: TileLike): number { return ((t.overBits || (isRoadDeck(t) ? t.road : t.rail) || 0) & 15); }
export function deckHalfWidth(t: TileLike): number { return isRoadDeck(t) ? carriageHalfWidth(visualLanes(t) || 2) + ROAD_EDGE : RAIL_HALF; }

interface MapIsh { width: number; height?: number; tiles: TileLike[] }
/** [index in span, span tile count] along (dx,dy), walking neighbour tiles while bridgeDeck is set. */
export function bridgeSpan(map: MapIsh, x: number, y: number, dx: number, dy: number): { index: number; count: number } {
  const W = map.width, H = map.height ?? Math.floor(map.tiles.length / W);
  const isDeck = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < W && j < H && map.tiles[j * W + i]?.bridgeDeck !== undefined;
  let back = 0, fwd = 0;
  while (back < 64 && isDeck(x - dx * (back + 1), y - dy * (back + 1))) back++;
  while (fwd < 64 && isDeck(x + dx * (fwd + 1), y + dy * (fwd + 1))) fwd++;
  return { index: back, count: back + fwd + 1 };
}
const mapOf = (c: TileCtx): MapIsh | null => ((c.hs as any).map as MapIsh | undefined) ?? null;
const groundLow = (c: TileCtx): number => Math.min(...c.hs.tileCorners(c.tx, c.ty)) * VSCALE;

function pier(c: TileCtx, fam: string, deckBottom: number, along: [number, number], hw: number): void {
  const g = groundLow(c);
  if (deckBottom - g < 0.02) return;
  const col = toLinear(STYLE[fam].pier), { tx: x, ty: y } = c, [ax, ay] = along, h = deckBottom - g;
  const px = -ay, py = ax;
  if (fam === 'timber' || fam === 'steel') { for (const s of [-1, 1]) box(c.mb, x + px * s * hw * 0.7, g, y + py * s * hw * 0.7, 1, 0, fam === 'steel' ? 0.04 : 0.03, fam === 'steel' ? 0.04 : 0.03, h, col); }
  else box(c.mb, x, g, y, ax, ay, 0.05, hw * 0.8, h, col);
}

/** Bridge deck of a tile: slab per arm, parapets/truss/cables per family, piers. Road/rail surface is drawn by the ribbons at deck height. */
export function buildBridgeDeck(c: TileCtx, t: TileLike): void {
  const fam = bridgeFamily(t.bridgeType), st = STYLE[fam], { tx: x, ty: y } = c;
  const layer = isRoadDeck(t) ? 'road' : 'rail', hw = deckHalfWidth(t), depth = st.depth * VSCALE;
  let mask = deckMask(t);
  const straightAxis: [number, number] | null = mask === 5 || mask === 0 ? [0, 1] : mask === 10 ? [1, 0] : null;
  if (mask === 0) mask = 5;
  const deck = toLinear(st.deck), side = toLinear(st.side), top = toLinear(st.top);
  const H = (fx: number, fy: number): number => sampleH(c.hs, x, y, fx, fy, layer) * VSCALE;
  const hc = H(x, y);
  box(c.mb, x, hc - depth - 0.012, y, 1, 0, hw, hw, depth, side);
  for (const d of armsOf(mask)) {
    const ex = x + DX[d] * 0.5, ey = y + DY[d] * 0.5, he = H(ex, ey);
    bar(c.mb, [x, hc - depth / 2 - 0.012, y], [ex, he - depth / 2 - 0.012, ey], hw * 2, depth, side);
    const px = -DY[d], py = DX[d];
    if (fam === 'timber' || fam === 'concrete' || fam === 'suspension' || fam === 'tubular') {
      const ph = (fam === 'timber' ? 0.4 : fam === 'concrete' ? PARAPET_H * 0.5 : 0.3) * VSCALE * 2;
      for (const s of [-1, 1]) bar(c.mb, [x + px * s * (hw - 0.012), hc + ph / 2, y + py * s * (hw - 0.012)], [ex + px * s * (hw - 0.012), he + ph / 2, ey + py * s * (hw - 0.012)], 0.022, ph, top);
    }
  }
  if (!straightAxis) return;
  const [ax, ay] = straightAxis, px = -ay, py = ax;
  const m = mapOf(c);
  const sp = m ? bridgeSpan(m, x, y, ax, ay) : { index: 0, count: 1 };
  const k = sp.index, n = sp.count;
  const along = (u: number): [number, number] => [x + ax * u, y + ay * u];
  if (fam === 'steel') {
    const th = TRUSS_H * VSCALE;
    for (const s of [-1, 1]) {
      const a = along(-0.5), b = along(0.5), a2: V3 = [a[0] + px * s * hw, H(a[0], a[1]) + th, a[1] + py * s * hw], b2: V3 = [b[0] + px * s * hw, H(b[0], b[1]) + th, b[1] + py * s * hw];
      bar(c.mb, a2, b2, 0.025, 0.025, top);
      for (const u of [-0.5, 0, 0.5]) { const p = along(u); bar(c.mb, [p[0] + px * s * hw, H(p[0], p[1]), p[1] + py * s * hw], [p[0] + px * s * hw, H(p[0], p[1]) + th, p[1] + py * s * hw], 0.02, 0.02, top); }
      const m0 = along(-0.5), m1 = along(0);
      bar(c.mb, [m0[0] + px * s * hw, H(m0[0], m0[1]), m0[1] + py * s * hw], [m1[0] + px * s * hw, H(m1[0], m1[1]) + th, m1[1] + py * s * hw], 0.015, 0.015, top);
      const m2 = along(0.5);
      bar(c.mb, [m1[0] + px * s * hw, H(m1[0], m1[1]) + th, m1[1] + py * s * hw], [m2[0] + px * s * hw, H(m2[0], m2[1]), m2[1] + py * s * hw], 0.015, 0.015, top);
    }
  } else if (fam === 'suspension' || fam === 'tubular') {
    const cab = fam === 'suspension' ? (s: number): number => SAG + (PYLON - SAG) * Math.pow(2 * s - 1, 2) : (s: number): number => ARCH * 4 * s * (1 - s);
    const steps = 3;
    for (const sd of [-1, 1]) {
      let prev: V3 | null = null;
      for (let i = 0; i <= steps; i++) {
        const u = -0.5 + i / steps, p = along(u), s = (k + 0.5 + u) / n;
        const q: V3 = [p[0] + px * sd * hw, H(p[0], p[1]) + cab(Math.max(0, Math.min(1, s))) * VSCALE, p[1] + py * sd * hw];
        if (prev) bar(c.mb, prev, q, 0.02, 0.02, top);
        if (i === steps / 2 || i === 0) bar(c.mb, [q[0], H(p[0], p[1]), q[2]], q, 0.01, 0.01, top);
        prev = q;
      }
      if (fam === 'suspension' && (k === 0 || k === n - 1)) {
        const e = along(k === 0 ? -0.4 : 0.4);
        box(c.mb, e[0] + px * sd * hw, hc, e[1] + py * sd * hw, 1, 0, 0.035, 0.035, PYLON * VSCALE, toLinear('#7b8798'));
      }
    }
  }
  const every = PIER_EVERY[fam] ?? 2, isPier = every > 0 ? k % every === 0 : (k === 0 || k === n - 1);
  if (isPier) pier(c, fam, hc - depth - 0.012, straightAxis, hw);
}

/** High-speed viaduct (trk 2/3): slab under the lifted rail + a pier to the ground. */
export function buildViaduct(c: TileCtx, mask: number): void {
  const { tx: x, ty: y } = c, col = toLinear('#9aa1ab'), hc = sampleH(c.hs, x, y, x, y, 'rail') * VSCALE;
  for (const d of armsOf(mask)) {
    const ex = x + DX[d] * 0.5, ey = y + DY[d] * 0.5, he = sampleH(c.hs, x, y, ex, ey, 'rail') * VSCALE;
    bar(c.mb, [x, hc - 0.045, y], [ex, he - 0.045, ey], 0.3, 0.07, col);
  }
  const g = groundLow(c);
  if (hc - 0.08 - g > 0.02) box(c.mb, x, g, y, 1, 0, 0.05, 0.05, hc - 0.08 - g, col);
}

/** Grade-separated road: raised deck with parapets and end posts (rail stays at ground). */
export const GRADE_SEP_LIFT = 0.14;
export function buildGradeSepSupports(c: TileCtx, roadMask: number, hw: number): void {
  const { tx: x, ty: y } = c, col = toLinear('#8e969f'), g = sampleH(c.hs, x, y, x, y, 'rail') * VSCALE;
  const vertical = roadMask === 5, ax = vertical ? 0 : 1, ay = vertical ? 1 : 0, px = -ay, py = ax;
  for (const d of armsOf(roadMask)) {
    const ex = x + DX[d] * 0.5, ey = y + DY[d] * 0.5;
    bar(c.mb, [x, g + GRADE_SEP_LIFT - 0.03, y], [ex, g + GRADE_SEP_LIFT - 0.03, ey], hw * 2, 0.05, col);
    for (const s of [-1, 1]) bar(c.mb, [x + px * s * hw, g + GRADE_SEP_LIFT + 0.03, y + py * s * hw], [ex + px * s * hw, g + GRADE_SEP_LIFT + 0.03, ey + py * s * hw], 0.02, 0.06, col);
  }
  for (const s of [-1, 1]) for (const e of [-0.45, 0.45]) box(c.mb, x + ax * e + px * s * hw * 0.8, g, y + ay * e + py * s * hw * 0.8, 1, 0, 0.02, 0.02, GRADE_SEP_LIFT, toLinear('#3a3f47'));
}

/** Aqueduct deck: water channel slab at aq.level with two pillars to the valley floor. */
export function buildAqueduct(c: TileCtx, t: TileLike): void {
  const aq = t.aqueduct, { tx: x, ty: y } = c, h = aq.level * VSCALE, g = groundLow(c), slab = toLinear('#64748b'), water = toLinear('#1e5f8a');
  const alongX = aq.dir === 2 || aq.dir === 8, ax = alongX ? 1 : 0, ay = alongX ? 0 : 1, px = -ay, py = ax;
  box(c.mb, x, h - 0.1, y, 1, 0, 0.5, 0.5, 0.1, slab);
  box(c.mb, x, h - 0.012, y, 1, 0, 0.44, 0.44, 0.012, water);
  for (const s of [-1, 1]) if (h - 0.1 - g > 0.02) box(c.mb, x + px * s * 0.3, g, y + py * s * 0.3, 1, 0, 0.05, 0.05, h - 0.1 - g, slab);
}

/** Tunnel portal headwall on the edge facing the underground run. */
export function buildPortal(c: TileCtx, t: TileLike): void {
  const m = mapOf(c);
  if (!m) return;
  const { tx: x, ty: y } = c, mask = (t.rail || t.road) & 15, axisX = mask === 10;
  const [ax, ay] = axisX ? [1, 0] : [0, 1];
  const inside = (dx: number, dy: number): boolean => !!m.tiles[(y + dy) * m.width + x + dx]?.tunnel;
  const sgn = inside(ax, ay) ? 1 : inside(-ax, -ay) ? -1 : 0;
  if (!sgn) return;
  const px = -ay, py = ax, ex = x + ax * sgn * 0.46, ey = y + ay * sgn * 0.46;
  const g = sampleH(c.hs, x, y, ex, ey, t.rail ? 'rail' : 'road') * VSCALE, stone = toLinear('#8a8478'), dark = toLinear('#16181c');
  const along = axisX ? [1, 0] : [0, 1];
  for (const s of [-1, 1]) box(c.mb, ex + px * s * 0.26, g, ey + py * s * 0.26, along[0], along[1], 0.05, 0.1, 0.34, stone);
  box(c.mb, ex, g + 0.3, ey, along[0], along[1], 0.05, 0.36, 0.1, stone);
  box(c.mb, ex + ax * sgn * 0.03, g, ey + ay * sgn * 0.03, along[0], along[1], 0.01, 0.17, 0.3, dark);
}
