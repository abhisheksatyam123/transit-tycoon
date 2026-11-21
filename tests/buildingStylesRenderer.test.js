/**
 * Track B (Round 8) tests: Custom Architectural Style Renderer (buildingStyles.js).
 */
import { describe, test, expect } from 'bun:test';
import { drawStyledBuilding, SUPPORTED_BUILDING_STYLES } from '../js/renderer/layers/buildingStyles.js';
import { projectFootprint } from '../js/renderer/layers/cityBuildings.js';

const ALL_STYLES = [
  'farm',
  'greenhouse',
  'factory_auto',
  'factory_food',
  'warehouse',
  'tech_fab',
  'workshop',
  'bakery',
  'villa',
  'duplex',
  'courtyard',
  'terraced',
  'sky_res',
  'mine_iron',
  'mine_bauxite',
  'mine_coal',
  'steel_mill',
  'smelter',
  'concrete_plant',
  'university',
  'research_lab',
  'tech_campus',
];

/** Build a lightweight recording mock Canvas2D context that flags any non-finite coordinates. */
function makeMockCtx() {
  const ops = [];
  const fills = [];
  const strokes = [];
  const arcs = [];
  let saveDepth = 0;
  let badCoords = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  const track = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      badCoords++;
      return;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  return {
    ops,
    fills,
    strokes,
    arcs,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    get saveDepth() { return saveDepth; },
    get badCoords() { return badCoords; },
    bounds: () => ({ minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY }),
    save() { saveDepth++; ops.push('save'); },
    restore() { saveDepth--; ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { track(x, y); ops.push(['moveTo', x, y]); },
    lineTo(x, y) { track(x, y); ops.push(['lineTo', x, y]); },
    arc(x, y, r, s, e) {
      track(x, y);
      if (!Number.isFinite(r) || r < 0) badCoords++;
      arcs.push({ x, y, r, fillStyle: this.fillStyle });
      ops.push(['arc', x, y, r, s, e]);
    },
    ellipse(x, y, rx, ry, rot, s, e) {
      track(x, y);
      if (!Number.isFinite(rx) || rx < 0 || !Number.isFinite(ry) || ry < 0) badCoords++;
      arcs.push({ x, y, rx, ry, fillStyle: this.fillStyle });
      ops.push(['ellipse', x, y, rx, ry, rot, s, e]);
    },
    fillRect(x, y, w, h) {
      track(x, y);
      track(x + w, y + h);
      fills.push(this.fillStyle);
      ops.push(['fillRect', x, y, w, h]);
    },
    strokeRect(x, y, w, h) {
      track(x, y);
      track(x + w, y + h);
      strokes.push(this.strokeStyle);
      ops.push(['strokeRect', x, y, w, h]);
    },
    fill() { fills.push(this.fillStyle); ops.push('fill'); },
    stroke() { strokes.push(this.strokeStyle); ops.push('stroke'); },
    setLineDash(d) { ops.push(['setLineDash', d]); },
  };
}

function makeCorners(w = 2, h = 2, ox = 5, oy = 5, elev = 0) {
  const fp = projectFootprint(ox, oy, w, h, elev, 0.04);
  return [fp.N, fp.E, fp.S, fp.W];
}

function makeMeta(style, overrides = {}) {
  return {
    w: 2,
    h: 2,
    floors: 3,
    visualScale: 1,
    style,
    category: 'industrial',
    colors: { wall: '#cbd5e1', roof: '#475569', accent: '#38bdf8' },
    ...overrides,
  };
}

describe('buildingStyles custom architectural renderer', () => {
  test('exports all 22 supported styles', () => {
    expect(SUPPORTED_BUILDING_STYLES.length).toBe(22);
    for (const style of ALL_STYLES) {
      expect(SUPPORTED_BUILDING_STYLES).toContain(style);
    }
  });

  test('renders all 22 custom styles cleanly with zero Canvas errors, balanced save/restore, and no state mutation', () => {
    for (const style of ALL_STYLES) {
      const isCompact = style === 'workshop' || style === 'bakery' || style === 'villa';
      const w = isCompact ? 1 : 2;
      const h = isCompact ? 1 : 2;
      const corners = makeCorners(w, h);
      const meta = makeMeta(style, { w, h, floors: style === 'sky_res' ? 10 : 3 });
      const opts = { tick: 18, baseH: style === 'sky_res' ? 60 : 24 };

      const beforeCorners = JSON.stringify(corners);
      const beforeMeta = JSON.stringify(meta);
      const beforeOpts = JSON.stringify(opts);

      const ctx = makeMockCtx();
      const drawn = drawStyledBuilding(ctx, corners, meta, opts);

      expect(drawn).toBe(true);
      expect(ctx.badCoords).toBe(0);
      expect(ctx.saveDepth).toBe(0);
      expect(ctx.fills.length).toBeGreaterThanOrEqual(4);
      expect(ctx.bounds().width).toBeGreaterThan(10);
      expect(ctx.bounds().height).toBeGreaterThan(10);

      // Pure render-only: never mutates inputs
      expect(JSON.stringify(corners)).toBe(beforeCorners);
      expect(JSON.stringify(meta)).toBe(beforeMeta);
      expect(JSON.stringify(opts)).toBe(beforeOpts);
    }
  });

  test('returns false for unknown or missing styles without issuing draw calls', () => {
    const corners = makeCorners(2, 2);
    for (const badStyle of ['unknown_style', '', null, undefined, 'medieval_castle']) {
      const ctx = makeMockCtx();
      const drawn = drawStyledBuilding(ctx, corners, makeMeta(badStyle), { tick: 5, baseH: 20 });
      expect(drawn).toBe(false);
      expect(ctx.ops.length).toBe(0);
    }

    // Invalid ctx / meta / corners also safely return false
    const ctx = makeMockCtx();
    expect(drawStyledBuilding(null, corners, makeMeta('farm'), {})).toBe(false);
    expect(drawStyledBuilding(ctx, null, makeMeta('farm'), {})).toBe(false);
    expect(drawStyledBuilding(ctx, [corners[0]], makeMeta('farm'), {})).toBe(false);
    expect(ctx.ops.length).toBe(0);
  });

  test('animates smoke/steam puff coordinates deterministically with tick for factory_auto, factory_food, and bakery', () => {
    for (const style of ['factory_auto', 'factory_food', 'bakery']) {
      const corners = makeCorners(style === 'bakery' ? 1 : 2, style === 'bakery' ? 1 : 2);
      const meta = makeMeta(style);

      const ctxA1 = makeMockCtx();
      const ctxA2 = makeMockCtx();
      const ctxB = makeMockCtx();

      expect(drawStyledBuilding(ctxA1, corners, meta, { tick: 0, baseH: 24 })).toBe(true);
      expect(drawStyledBuilding(ctxA2, corners, meta, { tick: 0, baseH: 24 })).toBe(true);
      expect(drawStyledBuilding(ctxB, corners, meta, { tick: 15, baseH: 24 })).toBe(true);

      // Must emit smoke/steam puff arcs
      expect(ctxA1.arcs.length).toBeGreaterThanOrEqual(3);
      expect(ctxB.arcs.length).toBe(ctxA1.arcs.length);

      // Deterministic for identical tick
      expect(ctxA1.arcs).toEqual(ctxA2.arcs);

      // Coordinates change when tick advances
      const moved = ctxA1.arcs.some((a, i) => a.x !== ctxB.arcs[i].x || a.y !== ctxB.arcs[i].y);
      expect(moved).toBe(true);
    }
  });

  test('renders distinctive visual signatures across industry and residential archetypes', () => {
    // Farm: golden crops (#eab308) + classic red barn (#b91c1c)
    const farmCtx = makeMockCtx();
    drawStyledBuilding(farmCtx, makeCorners(3, 3), makeMeta('farm', { w: 3, h: 3 }), { tick: 0, baseH: 18 });
    expect(farmCtx.fills).toContain('#eab308');
    expect(farmCtx.fills).toContain('#65a34e');

    // Greenhouse: green crop rows + translucent sky-blue glass arch
    const ghCtx = makeMockCtx();
    drawStyledBuilding(ghCtx, makeCorners(2, 2), makeMeta('greenhouse'), { tick: 0, baseH: 18 });
    expect(ghCtx.fills).toContain('#22c55e');
    expect(ghCtx.fills.some((f) => f.startsWith('rgba(125,211,252'))).toBe(true);

    // Factory auto: skylight glass + parked car colors + dual smoke stacks
    const autoCtx = makeMockCtx();
    drawStyledBuilding(autoCtx, makeCorners(3, 2), makeMeta('factory_auto', { w: 3, h: 2 }), { tick: 10, baseH: 26 });
    expect(autoCtx.fills).toContain('#7dd3fc');
    expect(autoCtx.arcs.length).toBe(8);

    // Tech fab: solar panels (#1e3a8a) + white cooling units + cooling fan arcs
    const fabCtx = makeMockCtx();
    drawStyledBuilding(fabCtx, makeCorners(2, 2), makeMeta('tech_fab'), { tick: 0, baseH: 24 });
    expect(fabCtx.fills).toContain('#1e3a8a');
    expect(fabCtx.arcs.length).toBeGreaterThanOrEqual(2);

    // Bakery: terracotta & cream awning stripes
    const bakeryCtx = makeMockCtx();
    drawStyledBuilding(bakeryCtx, makeCorners(1, 1), makeMeta('bakery', { w: 1, h: 1 }), { tick: 4, baseH: 14 });
    expect(bakeryCtx.fills).toContain('#c2410c');
    expect(bakeryCtx.fills).toContain('#fef3c7');

    // Courtyard: bright green inner courtyard + tiny trees
    const courtCtx = makeMockCtx();
    drawStyledBuilding(courtCtx, makeCorners(2, 2), makeMeta('courtyard', { category: 'residential' }), { tick: 0, baseH: 30 });
    expect(courtCtx.fills).toContain('#4ade80');
    expect(courtCtx.arcs.length).toBeGreaterThanOrEqual(6);

    // Sky res: twin towers + bright glass skybridge + height responds to opts.baseH
    const skyShort = makeMockCtx();
    const skyTall = makeMockCtx();
    drawStyledBuilding(skyShort, makeCorners(2, 2), makeMeta('sky_res', { floors: 6 }), { tick: 0, baseH: 34 });
    drawStyledBuilding(skyTall, makeCorners(2, 2), makeMeta('sky_res', { floors: 12 }), { tick: 0, baseH: 68 });
    expect(skyTall.fills).toContain('rgba(56,189,248,0.82)');
    expect(skyTall.bounds().height).toBeGreaterThan(skyShort.bounds().height);
  });
});
