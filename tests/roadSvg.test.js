import { test, expect, describe } from 'bun:test';
import { U, roadBands, ribbonItems, junctionItems, itemsToSvg, polyD, svgCanvasReady, svgJunctionSprite, SVG_PAD_X, SVG_PAD_Y } from '../js/renderer/svg/roadSvg.js';
import { TILE_W, TILE_H } from '../js/renderer/iso.js';

const TOWN = { paved: true, cls: 0, hwy: false };
const AVE = { paved: true, cls: 2, hwy: false };
const RURAL = { paved: false, cls: 0, hwy: false };
const HWY = { paved: false, cls: 0, hwy: true };

describe('SVG road art', () => {
  test('bands are concentric (non-increasing half widths) and fit the tile', () => {
    for (const s of [TOWN, AVE, RURAL, HWY, { ...AVE, bridge: true }, { ...HWY, bridge: true }]) {
      const b = roadBands(s);
      expect(b.length).toBeGreaterThan(3);
      for (let i = 1; i < b.length; i++) expect(b[i].h).toBeLessThanOrEqual(b[i - 1].h + 1e-9);
      expect(b[0].h).toBeLessThanOrEqual(s.bridge ? 0.55 : 0.5); // bridge parapets may overhang the tile edge
    }
  });

  test('avenues carry a yellow centre band, town streets dashed white, highways a median', () => {
    expect(roadBands(AVE).some((b) => b.c === '#efbf3a')).toBe(true);
    expect(roadBands(TOWN).some((b) => b.dash && b.mark)).toBe(true);
    expect(roadBands(HWY).some((b) => b.c === '#5f8f3c')).toBe(true);
    expect(roadBands(RURAL).some((b) => b.walk)).toBe(false);
  });

  test('ribbon dash offsets follow arc length (continuous across tiles)', () => {
    const a = ribbonItems([{ p: [-6, 64, 134, 64], t0: 0 }], TOWN).filter((i) => i.dash && i.stroke === '#f1f1ea');
    const b = ribbonItems([{ p: [-6, 64, 134, 64], t0: 1 }], TOWN).filter((i) => i.dash && i.stroke === '#f1f1ea');
    expect(a.length).toBe(1);
    expect(a[0].off).toBe(b[0].off); // dash period is one tile
    const c = ribbonItems([{ p: [-6, 64, 134, 64], t0: 0.5 }], TOWN).filter((i) => i.dash && i.stroke === '#f1f1ea');
    expect(c[0].off).not.toBe(a[0].off);
  });

  test('junctions: arms, kerb fillets (arc commands), zebras on town crossroads only', () => {
    const x = junctionItems(15, TOWN);
    expect(x.some((i) => i.fill && /A/.test(i.d))).toBe(true);
    expect(x.some((i) => i.dash && i.stroke === '#f1f1ea')).toBe(true);
    const r = junctionItems(15, RURAL);
    expect(r.some((i) => i.dash)).toBe(false);
    expect(junctionItems(0, TOWN)).toEqual([]);
    // dead end: round caps (turning disc)
    expect(junctionItems(1, TOWN).some((i) => i.cap === 'round')).toBe(true);
  });

  test('itemsToSvg emits a standalone iso-projected SVG document', () => {
    const svg = itemsToSvg(junctionItems(7, AVE));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('transform="matrix(0.25 0.125 -0.25 0.125 32 0)"');
    expect(svg).toContain('clip-path="url(#tile)"');
    expect((svg.match(/<path /g) || []).length).toBeGreaterThan(5);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  test('polyD quantises to 0.1 units', () => {
    expect(polyD([0, 0, U / 3, 1.04])).toBe('M0 0L42.7 1');
  });

  test('no Path2D (bun): canvas backend reports unavailable, sprites fall back (null)', () => {
    if (typeof Path2D !== 'undefined') return;
    expect(svgCanvasReady()).toBe(false);
    expect(svgJunctionSprite(15, TOWN, () => ({}))).toBe(null);
  });
});

test('bridge deck keeps the land road bands (pieces drawn by water and land tiles match)', () => {
  const land = roadBands({ paved: false, cls: 0, hwy: true });
  const deck = roadBands({ paved: false, cls: 0, hwy: true, bridge: true });
  expect(deck.slice(deck.length - land.length)).toEqual(land);
});

test('corner node tiles use curved ribbons with continuous markings', () => {
  const it = junctionItems(12, { paved: true, cls: 2, hwy: false });
  expect(it.some((i) => i.stroke === '#efbf3a')).toBe(true); // avenue double yellow runs through the corner
  expect(it.every((i) => i.cap === 'butt')).toBe(true);
});

test('SVG road sprites are padded beyond the tile bbox (overlap kills AA seams)', () => {
  // content is drawn up to OVER (6 SVG units) past the tile: that is ~3 world px horizontally and ~0.75
  // vertically, so a bare TILE_W x TILE_H sprite would cut strokes on its bbox edge
  expect(SVG_PAD_X).toBeGreaterThanOrEqual(3);
  expect(SVG_PAD_Y).toBeGreaterThanOrEqual(1);
  expect(SVG_PAD_X).toBeLessThan(TILE_W / 4);
  expect(SVG_PAD_Y).toBeLessThan(TILE_H / 4);
});

test('junction ribbon takes a global dash phase (t0) so it matches the neighbouring net tile', () => {
  const phase = 0.7;
  const j = junctionItems(5, { ...TOWN, cls: 2 }, { t0: phase }).find((i) => i.stroke === '#f1f1ea' && i.dash);
  const r = ribbonItems([{ p: [-6, 64, 134, 64], t0: phase }], { ...TOWN, cls: 2 }).find((i) => i.stroke === '#f1f1ea' && i.dash);
  expect(j).toBeTruthy();
  expect(r).toBeTruthy();
  expect(j.off).toBe(r.off);
  const j0 = junctionItems(5, { ...TOWN, cls: 2 }).find((i) => i.stroke === '#f1f1ea' && i.dash);
  expect(j0.off).not.toBe(j.off); // default local phase is unchanged (tests/standalone)
});
