import { test, expect, describe } from 'bun:test';
import { U, roadBands, ribbonItems, junctionItems, itemsToSvg, polyD, svgCanvasReady, svgJunctionSprite, SVG_PAD_X, SVG_PAD_Y } from '../js/renderer/svg/infrastructure/roadSvg.js';
import { TILE_W, TILE_H } from '../js/renderer/iso.js';

const TOWN = { paved: true, cls: 0, hwy: false };
const AVE = { paved: true, cls: 2, hwy: false, lanes: 4 }; // 4 lanes: double yellow centre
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
  const it = junctionItems(12, { paved: true, cls: 2, hwy: false, lanes: 4 });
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

import { lanesOf, junctionItems as jItems } from '../js/renderer/svg/infrastructure/roadSvg.js';
import { carriageHalfWidth, isPavedRoad } from '../js/config/roadTypes.js';
import { roadLaneGeometry } from '../js/config/roadSide.js';

/** Carriageway half width drawn for a style: town kerb (paved), asphalt (rural), outer asphalt (highway). */
function drawnHalf(s) {
  const b = roadBands(s);
  if (s.hwy) return b.find((q) => q.role === 'asphalt').h;
  if (s.paved) return b.find((q) => q.role === 'kerb').h - 0.034;
  return b.find((q) => q.role === 'asphalt').h;
}

describe('lane-driven road widths', () => {
  test('lanesOf: explicit lanes, else the visual default of the class', () => {
    expect(lanesOf({ paved: false, cls: 0, hwy: false })).toBe(2);
    expect(lanesOf({ paved: true, cls: 2, hwy: false })).toBe(6);
    expect(lanesOf({ paved: true, cls: 3, hwy: false })).toBe(4);
    expect(lanesOf({ paved: false, cls: 0, hwy: true })).toBe(4);
    expect(lanesOf({ paved: true, cls: 0, hwy: false, lanes: 1 })).toBe(1);
    expect(lanesOf({ paved: true, cls: 0, hwy: false, lanes: 9 })).toBe(6);
  });

  test('carriage half width strictly increases with lanes 1..6 (paved, rural, highway)', () => {
    for (const base of [{ paved: true, cls: 0, hwy: false }, { paved: false, cls: 0, hwy: false }, { paved: false, cls: 0, hwy: true }]) {
      let prev = 0;
      for (let n = 1; n <= 6; n++) {
        const h = drawnHalf({ ...base, lanes: n });
        expect(h).toBeGreaterThan(prev);
        prev = h;
      }
    }
    // paved and rural carriages match the shared contract exactly
    for (let n = 1; n <= 6; n++) {
      expect(drawnHalf({ paved: true, cls: 0, hwy: false, lanes: n })).toBeCloseTo(carriageHalfWidth(n), 9);
      expect(drawnHalf({ paved: false, cls: 0, hwy: false, lanes: n })).toBeCloseTo(carriageHalfWidth(n), 9);
    }
  });

  test('marking rules by lane count: 1 none, 2 dashed centre, 4 double yellow, 6 median', () => {
    const marks = (n) => roadBands({ paved: true, cls: 0, hwy: false, lanes: n });
    const at0 = (b) => b.filter((q) => q.h < 0.03 && q.mark);
    // 1 lane: no centre marking
    expect(at0(marks(1)).length).toBe(0);
    // 2 lanes: dashed white centre line
    expect(at0(marks(2)).some((q) => q.c === '#f1f1ea' && q.dash)).toBe(true);
    // 4 lanes: double solid yellow centre (0.024), dashed white divider at equal midpoint 0.206 (+0.007 = 0.213)
    const m4 = marks(4);
    expect(m4.some((q) => q.c === '#efbf3a' && q.h === 0.024)).toBe(true);
    expect(m4.some((q) => q.c === '#f1f1ea' && q.dash && Math.abs(q.h - 0.213) < 1e-9)).toBe(true);
    // 6 lanes: planted median (kerb 0.038 + green 0.024) at the centre, and no yellow
    const m6 = marks(6);
    expect(m6.some((q) => q.c === '#5f8f3c' && q.median && Math.abs(q.h - 0.024) < 1e-9)).toBe(true);
    expect(m6.some((q) => q.c === '#d9d5cb' && q.median && Math.abs(q.h - 0.038) < 1e-9)).toBe(true);
    expect(m6.some((q) => q.c === '#efbf3a')).toBe(false);
    // highway: median always, rural 1 lane: no centre dash
    expect(roadBands({ paved: false, cls: 0, hwy: true, lanes: 4 }).some((q) => q.c === '#5f8f3c')).toBe(true);
    expect(roadBands({ paved: false, cls: 0, hwy: false, lanes: 1 }).some((q) => q.dash && q.h < 0.03)).toBe(false);
  });

  test('uniform lane widths across 2/4/6-lane roads and highways, and exact alignment with roadSide.js', () => {
    const cases = [
      { label: '2-lane street', style: { paved: true, cls: 0, hwy: false, lanes: 2 }, tile: { road: 10, roadLanes: 2 }, expectedLaneW: 0.305, perDir: 1 },
      { label: '4-lane avenue', style: { paved: true, cls: 0, hwy: false, lanes: 4 }, tile: { road: 10, roadLanes: 4 }, expectedLaneW: 0.182, perDir: 2 },
      { label: '6-lane boulevard', style: { paved: true, cls: 0, hwy: false, lanes: 6 }, tile: { road: 10, roadLanes: 6 }, expectedLaneW: (0.433 - 0.038) / 3, perDir: 3 },
      { label: '4-lane highway', style: { paved: false, cls: 0, hwy: true, lanes: 4 }, tile: { road: 10, roadLanes: 4, highway: 1 }, expectedLaneW: 0.198, perDir: 2 },
    ];
    for (const c of cases) {
      const geom = roadLaneGeometry(c.tile);
      const bands = roadBands(c.style);
      const dividers = bands
        .filter((q) => q.c === '#f1f1ea' && q.dash && q.h > 0.03)
        .map((q) => q.h - 0.007)
        .sort((a, b) => a - b);
      // Number of internal lane dividers per side is perDir - 1
      expect(dividers.length).toBe(c.perDir - 1);
      // Boundaries from medianHalf to outerEdge split into equal-width lanes
      const bounds = [geom.medianHalf, ...dividers, geom.outerEdge];
      for (let i = 0; i < c.perDir; i++) {
        const laneW = bounds[i + 1] - bounds[i];
        expect(laneW).toBeCloseTo(c.expectedLaneW, 6);
        // Each vehicle lane center from roadSide.js (ordered outermost -> innermost) sits at the exact midpoint
        const mid = (bounds[i] + bounds[i + 1]) / 2;
        const simCenter = geom.forwardLanes[c.perDir - 1 - i];
        expect(simCenter).toBeCloseTo(mid, 9);
      }
    }
  });

  test('junction arms with different lanes stroke different widths', () => {
    const own = { paved: false, cls: 0, hwy: false, lanes: 6 };
    const items = jItems(7, own, { armStyles: { 1: { paved: false, lanes: 2 } } }); // N narrow, E and S own width
    const asphaltRound = (d) => items.find((i) => i.cap === 'round' && i.stroke === '#3c4149' && i.d.startsWith(d));
    const north = asphaltRound('M64 64L64 ');
    const east = asphaltRound('M64 64L132 64');
    expect(north).toBeTruthy();
    expect(east).toBeTruthy();
    expect(north.w).toBeLessThan(east.w);
    expect(north.w).toBeCloseTo(2 * carriageHalfWidth(2) * 128, 6); // rural asphalt = carriage half width
  });

  test('two-arm straight node with unequal lanes tapers (filled trapezoids), equal lanes do not', () => {
    const s = { paved: true, cls: 0, hwy: false, lanes: 4 };
    const tapered = jItems(5, s, { armStyles: { 1: { paved: true, lanes: 2 } } });
    expect(tapered.filter((i) => i.fill).length).toBeGreaterThanOrEqual(4); // walk, kerb, gutter, asphalt
    const equal = jItems(5, s, { armStyles: { 1: { paved: true, lanes: 4 } } });
    expect(equal.filter((i) => i.fill).length).toBe(0);
  });

  test('sprite cache keys include lanes (and per-arm lanes)', () => {
    const hadPath2D = typeof globalThis.Path2D !== 'undefined';
    if (!hadPath2D) globalThis.Path2D = class {};
    try {
      const mk = () => ({ made: true });
      const s2 = { paved: false, cls: 0, hwy: false, lanes: 2 };
      const s4 = { ...s2, lanes: 4 };
      const a = svgJunctionSprite(7, s2, mk);
      const b = svgJunctionSprite(7, s4, mk);
      expect(a).toBeTruthy();
      expect(b).toBeTruthy();
      expect(a).not.toBe(b);
      expect(svgJunctionSprite(7, s2, mk)).toBe(a); // cached
      const c = svgJunctionSprite(7, s2, mk, { 1: { paved: false, lanes: 1 } });
      expect(c).not.toBe(a);
    } finally {
      if (!hadPath2D) delete globalThis.Path2D;
    }
  });

  test('player avenues and boulevards count as paved and 6-lane always renders planted green median', () => {
    expect(isPavedRoad({ road: 5, owner: 'company', roadType: 'avenue', roadLanes: 4 })).toBe(true);
    expect(isPavedRoad({ road: 5, owner: 'company', roadType: 'boulevard', roadLanes: 6 })).toBe(true);
    expect(isPavedRoad({ road: 5, owner: 'company', roadType: 'street', roadLanes: 2 })).toBe(false);
    expect(isPavedRoad({ road: 5, owner: 'company', highway: 1, roadType: 'highway', roadLanes: 4 })).toBe(false);
    const m6Unpaved = roadBands({ paved: false, cls: 0, hwy: false, lanes: 6 });
    expect(m6Unpaved.some((q) => q.c === '#5f8f3c' && q.median)).toBe(true);
    const m4 = roadBands({ paved: true, cls: 0, hwy: false, lanes: 4 });
    expect(m4.some((q) => q.c === '#efbf3a' && q.h === 0.024)).toBe(true);
    expect(m4.some((q) => q.h === 0.032 && q.mark)).toBe(true);
  });
});
