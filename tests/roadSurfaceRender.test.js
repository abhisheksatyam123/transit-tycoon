import { describe, test, expect } from 'bun:test';
import { shadeRoad, junctionSprite, paintJunction } from '../js/renderer/net/roadStyle.js';

const AA = 1.2 / 128;
const px = (surface, d, t = 0.3) => {
  const out = new Uint8ClampedArray(4);
  const ok = shadeRoad(out, 0, d, t, { paved: false, cls: 0, hwy: false, aa: AA, px: 3, py: 4, surface });
  return { ok, r: out[0], g: out[1], b: out[2], a: out[3] };
};

describe('road surface shading (shadeRoad)', () => {
  test('missing surface renders exactly like asphalt', () => {
    for (const d of [0, 0.05, 0.12, 0.2, 0.3]) {
      for (const t of [0.1, 0.3, 0.77]) {
        expect(px(undefined, d, t)).toEqual(px('asphalt', d, t));
      }
    }
  });

  test('dirt is brownish at the centre line', () => {
    const p = px('dirt', 0);
    expect(p.ok).toBe(true);
    expect(p.r).toBeGreaterThan(p.b + 30);
  });

  test('cobble differs from asphalt', () => {
    expect(px('cobble', 0.05)).not.toEqual(px('asphalt', 0.05));
    expect(px('cobble', 0)).not.toEqual(px('asphalt', 0));
  });

  test('dirt has no white/yellow line colour at centre or edge-line positions', () => {
    const A = 0.25; // carriage half width of a 2-lane local road is ~0.25
    for (const d of [0, 0.01, 0.02, 0.03, A - 0.02, A - 0.03, A]) {
      for (const t of [0.1, 0.3, 0.5, 0.9]) {
        const p = px('dirt', d, t);
        if (!p.ok) continue;
        const white = p.r > 200 && p.g > 200 && p.b > 200;
        const yellow = p.r > 200 && p.g > 150 && p.b < 120;
        expect(white).toBe(false);
        expect(yellow).toBe(false);
      }
    }
  });
});

describe('junction sprite cache keys (junctionSprite)', () => {
  const realDoc = globalThis.document;
  const makeCtx = () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, drawImage() {},
  });
  const install = () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => makeCtx() }) };
  };
  const mk = () => ({ made: true });
  const restore = () => { if (realDoc === undefined) delete globalThis.document; else globalThis.document = realDoc; };

  test('asphalt and dirt give different sprites; missing surface reuses asphalt', () => {
    install();
    try {
      const asphalt = junctionSprite(1, false, 0, mk, 2, 'asphalt');
      const dirt = junctionSprite(1, false, 0, mk, 2, 'dirt');
      const none = junctionSprite(1, false, 0, mk, 2);
      expect(asphalt).not.toBeNull();
      expect(dirt).not.toBeNull();
      expect(dirt).not.toBe(asphalt);
      expect(none).toBe(asphalt);
    } finally { restore(); }
  });

  test('paintJunction paints dirt pixels for a dead end', () => {
    const out = new Uint8ClampedArray(128 * 64 * 4);
    expect(paintJunction(out, 128, 64, 1, false, 0, 2, 'dirt')).toBe(true);
  });
});
