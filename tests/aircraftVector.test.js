import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { aircraftSprite } from '../js/renderer/sprites/aircraft.js';

/** Minimal canvas stub: records path points in sprite-local px (after the anchor translate). */
let pts = [];
let fills = 0, strokes = 0;
function stubCanvas() {
  const st = [];
  let tx = 0, ty = 0, sc = 1;
  const ctx = {
    lineJoin: '', lineCap: '', lineWidth: 1, strokeStyle: '', fillStyle: '', globalAlpha: 1,
    scale(s) { sc *= s; }, translate(x, y) { tx += x; ty += y; },
    save() { st.push([tx, ty, sc]); }, restore() { [tx, ty, sc] = st.pop(); },
    beginPath() {}, closePath() {},
    moveTo(x, y) { pts.push([x, y]); }, lineTo(x, y) { pts.push([x, y]); },
    fill() { fills++; }, stroke() { strokes++; },
    fillRect(x, y, w, h) { fills++; pts.push([x, y], [x + w, y + h]); },
  };
  return { width: 0, height: 0, getContext: () => ctx };
}

let had;
beforeAll(() => { had = globalThis.document; globalThis.document = { createElement: () => stubCanvas() }; });
afterAll(() => { if (had === undefined) delete globalThis.document; else globalThis.document = had; });

const MODELS = ['ac_li2', 'ac_il14', 'ac_tu104', 'ac_tu134', 'ac_il86', 'ac_b777', 'ac_a320', 'ac_ssj100', 'ac_tricario', 'ac_guru_x2', 'unknown'];

describe('vector-style aircraft', () => {
  test('every model and heading draws finite geometry inside the 120 px sprite box', () => {
    for (const m of MODELS) for (let h = 0; h < 8; h++) {
      pts = []; fills = 0; strokes = 0;
      const sp = aircraftSprite(m, h, h % 4, false, h === 3 ? '#e11d48' : undefined, true);
      expect([sp.w, sp.h, sp.ax, sp.ay]).toEqual([120, 120, 60, 60]); // same box/anchor as the classic sprite
      expect(fills + strokes).toBeGreaterThan(10);
      for (const [x, y] of pts) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(Math.abs(x)).toBeLessThan(60);
        expect(Math.abs(y)).toBeLessThan(60);
      }
    }
  });

  test('vector and classic sprites are cached separately', () => {
    const a = aircraftSprite('ac_a320', 2, 0, false, undefined, true);
    const b = aircraftSprite('ac_a320', 2, 0, false);
    expect(a).not.toBe(b);
    expect(aircraftSprite('ac_a320', 2, 0, false, undefined, true)).toBe(a);
  });
});
