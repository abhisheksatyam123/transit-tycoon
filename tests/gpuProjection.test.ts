import { describe, test, expect } from 'bun:test';
import { OrthographicCamera } from 'three';
import { configureCamera, tileToWorld, worldToViewport } from '../js/gpu/projection.ts';
import { tileToScreen } from '../js/renderer/iso.js';
import { Camera } from '../js/renderer/camera.js';

const cases: [number, number, number, number, number, number][] = [
  // x, y, h, zoom, camX, camY
  [10, 10, 0, 1, 0, 160], [37, 12, 3, 1, 400, 700], [0, 0, 0, 0.5, 0, 0], [255, 255, 7, 0.5, 0, 8000],
  [64.5, 20.25, 2.5, 2, -300, 500], [100, 3, 12, 4, 2200, 1700], [12, 90, 1, 1.5, -1800, 1300],
];

describe('gpu projection matches the canvas camera', () => {
  for (const [x, y, h, zoom, px, py] of cases) {
    test('tile ' + [x, y, h].join(',') + ' zoom ' + zoom + ' pan ' + px + ',' + py, () => {
      const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
      const W = 1280, H = 720;
      configureCamera(cam, px, py, zoom, W, H);
      const got = worldToViewport(cam, tileToWorld(x, y, h), W, H);
      const c = new Camera(); c.x = px; c.y = py; c.zoom = zoom; c.viewW = W; c.viewH = H;
      const s = tileToScreen(x, y, h);
      const want = c.worldToScreen(s.x, s.y);
      expect(got.x).toBeCloseTo(want.x, 3);
      expect(got.y).toBeCloseTo(want.y, 3);
    });
  }
  test('depth increases toward the viewer (south / higher)', () => {
    const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    configureCamera(cam, 0, 300, 1, 800, 600);
    const zOf = (x: number, y: number, h: number): number => { const p = tileToWorld(x, y, h); const e = cam.matrixWorldInverse.elements; return -(e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]); };
    expect(zOf(11, 11, 0)).toBeLessThan(zOf(10, 10, 0)); // distance from camera: nearer (larger x+y) is smaller
    expect(zOf(10, 10, 3)).toBeLessThan(zOf(10, 10, 0));
  });
});
