/** Procedural low-poly vehicle models (tile units, +X forward, base y = 0). tint = livery-coloured parts (white, multiplied by the instance colour); fixed = everything else. */
import { MeshBuilder } from '../meshBuilder.js';
import { toLinear } from '../colors.js';
import type { MeshData } from '../types.js';
import type { Family } from './families.js';

export interface LoadSpec { mesh: MeshData; y0: number; h: number }
export interface VehicleModel { tint: MeshData | null; fixed: MeshData | null; load: LoadSpec | null; /** rotor height (spinning blades), 0 = none */ rotorY: number; /** ship family: bobs */ ship: boolean; /** aircraft */ air: boolean }

type RGB = readonly number[];
/** MeshBuilder for the fixed part that records a per-vertex night-emissive colour 'ec' (0 = unlit) for windows and head/tail lights */
class LitBuilder extends MeshBuilder {
  ec: RGB = [0, 0, 0]; ecs: number[] = [];
  override tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, r: number, g: number, b: number, hx = 0, hy = 1, hz = 0): void {
    super.tri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, hx, hy, hz);
    for (let i = 0; i < 3; i++) this.ecs.push(this.ec[0], this.ec[1], this.ec[2]);
  }
  override finish(): MeshData { const d = super.finish(); d.ec = Float32Array.from(this.ecs); return d; }
}
const WARM: RGB = [1, 0.8, 0.42], RED: RGB = [1, 0.08, 0.05];
const c = (h: string): RGB => toLinear(h);
const W: RGB = [1, 1, 1];
const DARK = c('#222428'), GLASS = c('#2c3e55'), STEEL = c('#6b7280'), WOOD = c('#8a6038'), WHITE = c('#e6e9ee');

function bx(mb: MeshBuilder, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rgb: RGB, em?: RGB): void {
  const lb = mb as LitBuilder; if (em && lb.ecs) lb.ec = em;
  mb.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], rgb, 0, 1, 0);
  mb.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], rgb, 0, 0, 1);
  mb.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], rgb, 0, 0, -1);
  mb.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], rgb, 1, 0, 0);
  mb.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], rgb, -1, 0, 0);
  if (em && lb.ecs) lb.ec = [0, 0, 0];
}
/** cylinder along X (axis through (y,z) = (cy,cz)) */
function cylX(mb: MeshBuilder, x0: number, x1: number, cy: number, cz: number, r: number, rgb: RGB, n = 6, rz = r): void {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const p0 = [cy + Math.sin(a0) * r, cz + Math.cos(a0) * rz], p1 = [cy + Math.sin(a1) * r, cz + Math.cos(a1) * rz];
    mb.quad([x0, p0[0], p0[1]], [x1, p0[0], p0[1]], [x1, p1[0], p1[1]], [x0, p1[0], p1[1]], rgb, 0, Math.sin(am), Math.cos(am));
    mb.tri(x1, cy, cz, x1, p0[0], p0[1], x1, p1[0], p1[1], rgb[0], rgb[1], rgb[2], 1, 0, 0);
    mb.tri(x0, cy, cz, x0, p0[0], p0[1], x0, p1[0], p1[1], rgb[0], rgb[1], rgb[2], -1, 0, 0);
  }
}
/** vertical cylinder */
function cylY(mb: MeshBuilder, cx: number, cz: number, y0: number, y1: number, r: number, rgb: RGB, n = 5): void {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
    mb.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], rgb, Math.cos(am), 0, Math.sin(am));
    mb.tri(cx, y1, cz, x0, y1, z0, x1, y1, z1, rgb[0], rgb[1], rgb[2], 0, 1, 0);
  }
}
/** wheel: cylinder along Z at (x, r) */
function wheel(mb: MeshBuilder, x: number, r: number, z0: number, z1: number, rgb: RGB = DARK, n = 4): void {
  const out = z1 > 0 && z1 >= -z0 ? z1 : z0, nz = out === z1 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + 0.4, a1 = ((i + 1) / n) * Math.PI * 2 + 0.4, am = (a0 + a1) / 2;
    const x0 = x + Math.cos(a0) * r, y0 = r + Math.sin(a0) * r, x1 = x + Math.cos(a1) * r, y1 = r + Math.sin(a1) * r;
    mb.quad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1], rgb, Math.cos(am), Math.sin(am), 0);
    mb.tri(x, r, out, x0, y0, out, x1, y1, out, rgb[0], rgb[1], rgb[2], 0, 0, nz);
  }
}
/** deck/hull prism: pointed bow, rectangular stern, from y0..y1 */
function hull(mb: MeshBuilder, x0: number, x1: number, hw: number, y0: number, y1: number, rgb: RGB, topRgb: RGB = rgb): void {
  const xb = x1 - (x1 - x0) * 0.22;
  const top = [[x0, y1, -hw], [xb, y1, -hw], [x1, y1, 0], [xb, y1, hw], [x0, y1, hw]];
  mb.tri(...top[0] as [number, number, number], ...top[1] as [number, number, number], ...top[4] as [number, number, number], ...topRgb as [number, number, number], 0, 1, 0);
  mb.tri(...top[1] as [number, number, number], ...top[3] as [number, number, number], ...top[4] as [number, number, number], ...topRgb as [number, number, number], 0, 1, 0);
  mb.tri(...top[1] as [number, number, number], ...top[2] as [number, number, number], ...top[3] as [number, number, number], ...topRgb as [number, number, number], 0, 1, 0);
  const bot = (p: number[]): number[] => [p[0], y0, p[2]];
  for (let i = 0; i < 4; i++) {
    const a = top[i], b = top[i + 1];
    mb.quad(bot(a), bot(b), b, a, rgb, (a[0] + b[0]) / 2 - (x0 + x1) / 2, 0, (a[2] + b[2]) / 2);
  }
  mb.quad(bot(top[4]), bot(top[0]), top[0], top[4], rgb, -1, 0, 0);
}

function build(fn: (t: MeshBuilder, f: MeshBuilder, l: MeshBuilder) => LoadSpec | void, rotorY = 0, ship = false, air = false, lamps = false): VehicleModel {
  const t = new MeshBuilder(512), f = new LitBuilder(512), l = new MeshBuilder(64);
  const ld = fn(t, f, l);
  if (lamps) {
    const a = t.finish(), b = f.finish();
    let x0 = 1e9, x1 = -1e9, z1 = 0, y1 = 0;
    for (const d of [a, b]) for (let i = 0; i < d.vertexCount; i++) { const x = d.position[i * 3]; if (x < x0) x0 = x; if (x > x1) x1 = x; z1 = Math.max(z1, Math.abs(d.position[i * 3 + 2])); y1 = Math.max(y1, d.position[i * 3 + 1]); }
    const y = Math.max(0.03, Math.min(0.07, y1 * 0.4)), hz = Math.max(0.012, z1 * 0.5);
    for (const sz of [-1, 1]) {
      bx(f, x1, x1 + 0.006, y, y + 0.014, sz * hz - 0.008, sz * hz + 0.008, c('#e8e2c8'), [1, 0.92, 0.65]);
      bx(f, x0 - 0.006, x0, y, y + 0.012, sz * hz - 0.007, sz * hz + 0.007, c('#7a1010'), RED);
    }
  }
  const ts = t.finish(), fs = f.finish();
  return { tint: ts.vertexCount ? ts : null, fixed: fs.vertexCount ? fs : null, load: ld ? { ...ld } : null, rotorY, ship, air };
}
function heap(l: MeshBuilder, x0: number, x1: number, z0: number, z1: number): LoadSpec {
  bx(l, x0, x1, 0, 1, z0, z1, W);
  return { mesh: l.finish(), y0: 0, h: 0 };
}
function withLoad(l: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y0: number, h: number): LoadSpec {
  const s = heap(l, x0, x1, z0, z1); s.y0 = y0; s.h = h; return s;
}

// ---------- rail ----------
function railChassis(f: MeshBuilder, L: number, hw: number, wheels: number[]): void {
  bx(f, -L / 2, L / 2, 0.04, 0.075, -hw, hw, DARK);
  for (const x of wheels) { wheel(f, x, 0.036, hw - 0.005, hw + 0.012); wheel(f, x, 0.036, -hw - 0.012, -hw + 0.005); }
}
function locoSteam(t: MeshBuilder, f: MeshBuilder): void {
  railChassis(f, 0.46, 0.07, [-0.15, 0.0, 0.15]);
  cylX(f, -0.04, 0.22, 0.125, 0, 0.058, c('#1f2326'));
  cylY(f, 0.19, 0, 0.16, 0.24, 0.022, c('#15171a'));
  cylY(f, 0.06, 0, 0.16, 0.19, 0.02, c('#a08a3a'));
  bx(t, -0.22, -0.05, 0.075, 0.22, -0.075, 0.075, W);
  bx(f, -0.235, -0.215, 0.14, 0.2, -0.05, 0.05, GLASS);
  bx(f, -0.22, -0.04, 0.22, 0.235, -0.085, 0.085, DARK);
}
function locoDiesel(t: MeshBuilder, f: MeshBuilder): void {
  railChassis(f, 0.46, 0.075, [-0.15, -0.07, 0.07, 0.15]);
  bx(t, -0.23, 0.23, 0.075, 0.15, -0.08, 0.08, W);
  bx(t, -0.23, -0.04, 0.15, 0.2, -0.07, 0.07, W);
  bx(f, -0.05, -0.04, 0.16, 0.19, -0.06, 0.06, GLASS, WARM);
  bx(f, 0.0, 0.2, 0.15, 0.165, -0.05, 0.05, DARK);
  bx(f, 0.226, 0.232, 0.09, 0.14, -0.05, 0.05, c('#f4e9b0'));
}
function locoElectric(t: MeshBuilder, f: MeshBuilder): void {
  railChassis(f, 0.46, 0.075, [-0.16, -0.07, 0.07, 0.16]);
  bx(t, -0.23, 0.23, 0.075, 0.18, -0.08, 0.08, W);
  bx(f, 0.225, 0.236, 0.12, 0.17, -0.06, 0.06, GLASS, WARM);
  bx(f, -0.22, -0.21, 0.12, 0.17, -0.06, 0.06, GLASS, WARM);
  bx(f, -0.05, 0.05, 0.18, 0.2, -0.07, 0.07, DARK);
  bx(f, -0.02, 0.02, 0.2, 0.26, -0.01, 0.01, DARK);
  bx(f, -0.04, 0.04, 0.26, 0.275, -0.07, 0.07, STEEL);
}
function locoMetro(t: MeshBuilder, f: MeshBuilder): void {
  railChassis(f, 0.46, 0.078, [-0.15, 0.15]);
  bx(t, -0.23, 0.18, 0.075, 0.185, -0.082, 0.082, W);
  mbNose(t, 0.18, 0.23, 0.075, 0.185, 0.082);
  bx(f, -0.2, 0.17, 0.11, 0.15, -0.0835, 0.0835, GLASS, WARM);
  bx(f, 0.19, 0.225, 0.12, 0.155, -0.06, 0.06, GLASS, WARM);
}
/** tapered nose block (x0..x1, narrowing to ~50%) */
function mbNose(mb: MeshBuilder, x0: number, x1: number, y0: number, y1: number, hw: number): void {
  const k = 0.5;
  mb.quad([x0, y1, -hw], [x1, y1, -hw * k], [x1, y1, hw * k], [x0, y1, hw], W, 0, 1, 0);
  mb.quad([x0, y0, hw], [x1, y0, hw * k], [x1, y1, hw * k], [x0, y1, hw], W, 0, 0, 1);
  mb.quad([x0, y0, -hw], [x1, y0, -hw * k], [x1, y1, -hw * k], [x0, y1, -hw], W, 0, 0, -1);
  mb.quad([x1, y0, -hw * k], [x1, y0, hw * k], [x1, y1, hw * k], [x1, y1, -hw * k], W, 1, 0, 0);
}
function locoMaglev(t: MeshBuilder, f: MeshBuilder): void {
  bx(f, -0.22, 0.22, 0.035, 0.06, -0.09, 0.09, c('#9aa3ad'));
  bx(t, -0.23, 0.17, 0.06, 0.165, -0.075, 0.075, W);
  mbNose(t, 0.17, 0.235, 0.06, 0.165, 0.075);
  bx(f, -0.2, 0.17, 0.1, 0.14, -0.0765, 0.0765, GLASS);
}
function wagBase(f: MeshBuilder, L = 0.42): void { railChassis(f, L, 0.075, [-0.12, 0.12]); }
function wagPass(t: MeshBuilder, f: MeshBuilder): void {
  wagBase(f); bx(t, -0.21, 0.21, 0.075, 0.17, -0.078, 0.078, W);
  bx(f, -0.19, 0.19, 0.11, 0.15, -0.0795, 0.0795, GLASS, WARM); bx(f, -0.22, 0.22, 0.17, 0.185, -0.07, 0.07, STEEL);
}
function wagMail(t: MeshBuilder, f: MeshBuilder): void {
  wagBase(f); bx(f, -0.21, 0.21, 0.075, 0.17, -0.078, 0.078, c('#b32424')); bx(t, -0.21, 0.21, 0.12, 0.135, -0.0795, 0.0795, W);
}
function wagHopper(t: MeshBuilder, f: MeshBuilder, l: MeshBuilder): LoadSpec {
  wagBase(f); const g = c('#6e7378');
  bx(f, -0.21, 0.21, 0.075, 0.09, -0.078, 0.078, g);
  bx(f, -0.21, 0.21, 0.09, 0.17, -0.078, -0.066, g); bx(f, -0.21, 0.21, 0.09, 0.17, 0.066, 0.078, g);
  bx(f, -0.21, -0.198, 0.09, 0.17, -0.066, 0.066, g); bx(f, 0.198, 0.21, 0.09, 0.17, -0.066, 0.066, g);
  bx(t, -0.21, 0.21, 0.17, 0.18, -0.08, 0.08, W);
  return withLoad(l, -0.19, 0.19, -0.062, 0.062, 0.09, 0.09);
}
function wagTank(t: MeshBuilder, f: MeshBuilder): void {
  wagBase(f); cylX(f, -0.2, 0.2, 0.13, 0, 0.062, c('#d6dce4'), 7); cylX(t, -0.03, 0.03, 0.13, 0, 0.0645, W, 7);
}
function wagFlat(t: MeshBuilder, f: MeshBuilder, l: MeshBuilder): LoadSpec {
  wagBase(f); bx(f, -0.21, 0.21, 0.075, 0.095, -0.078, 0.078, c('#5b4a3a'));
  for (const x of [-0.2, 0, 0.2]) { bx(f, x - 0.008, x + 0.008, 0.095, 0.15, -0.078, -0.07, DARK); bx(f, x - 0.008, x + 0.008, 0.095, 0.15, 0.07, 0.078, DARK); }
  bx(t, -0.21, -0.19, 0.075, 0.1, -0.08, 0.08, W);
  return withLoad(l, -0.19, 0.19, -0.065, 0.065, 0.095, 0.07);
}
function wagBox(t: MeshBuilder, f: MeshBuilder): void {
  wagBase(f); bx(f, -0.21, 0.21, 0.075, 0.17, -0.078, 0.078, c('#7a4b2a')); bx(t, -0.21, 0.21, 0.17, 0.182, -0.08, 0.08, W);
  bx(f, -0.04, 0.04, 0.09, 0.16, 0.078, 0.082, c('#4c2d18'));
}
function wagCattle(t: MeshBuilder, f: MeshBuilder): void {
  wagBase(f); bx(f, -0.21, 0.21, 0.075, 0.09, -0.078, 0.078, c('#5b4a3a'));
  for (let i = 0; i < 3; i++) { const y = 0.1 + i * 0.026; bx(f, -0.21, 0.21, y, y + 0.008, 0.07, 0.078, WOOD); bx(f, -0.21, 0.21, y, y + 0.008, -0.078, -0.07, WOOD); }
  bx(t, -0.21, 0.21, 0.175, 0.185, -0.08, 0.08, W);
  bx(f, -0.21, -0.2, 0.09, 0.175, -0.07, 0.07, WOOD); bx(f, 0.2, 0.21, 0.09, 0.175, -0.07, 0.07, WOOD);
}

// ---------- road ----------
function roadWheels(f: MeshBuilder, xs: number[], hw: number, r = 0.022): void {
  for (const x of xs) { wheel(f, x, r, hw - 0.015, hw + 0.005, DARK, 5); wheel(f, x, r, -hw - 0.005, -hw + 0.015, DARK, 5); }
}
function busCity(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.056; roadWheels(f, [-0.085, 0.085], hw - 0.002);
  bx(t, -0.135, 0.135, 0.03, 0.115, -hw, hw, W);
  bx(f, -0.12, 0.12, 0.07, 0.1, -hw - 0.002, hw + 0.002, GLASS, WARM); bx(f, 0.134, 0.14, 0.07, 0.1, -0.04, 0.04, GLASS, WARM);
  bx(f, -0.13, 0.13, 0.115, 0.122, -0.05, 0.05, c('#d9dde2'));
}
function busExpress(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.056; roadWheels(f, [-0.1, 0.09], hw - 0.002);
  bx(t, -0.15, 0.15, 0.03, 0.095, -hw, hw, W);
  bx(f, -0.15, 0.15, 0.095, 0.145, -hw, hw, c('#e6e9ee'));
  bx(f, -0.14, 0.14, 0.1, 0.135, -hw - 0.002, hw + 0.002, GLASS, WARM); bx(f, 0.149, 0.155, 0.1, 0.135, -0.045, 0.045, GLASS, WARM);
}
function busArticA(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.054; roadWheels(f, [-0.08, 0.07], hw - 0.002);
  bx(t, -0.13, 0.13, 0.03, 0.11, -hw, hw, W); bx(f, -0.12, 0.12, 0.065, 0.095, -hw - 0.002, hw + 0.002, GLASS, WARM);
  bx(f, -0.145, -0.13, 0.04, 0.1, -0.045, 0.045, DARK);
}
function busArticB(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.054; roadWheels(f, [0.0], hw - 0.002);
  bx(t, -0.14, 0.14, 0.03, 0.11, -hw, hw, W); bx(f, -0.13, 0.13, 0.065, 0.095, -hw - 0.002, hw + 0.002, GLASS, WARM);
  bx(f, 0.13, 0.15, 0.04, 0.1, -0.045, 0.045, DARK);
}
function tram(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.056; bx(f, -0.15, 0.15, 0.02, 0.035, -hw + 0.008, hw - 0.008, DARK);
  bx(t, -0.15, 0.15, 0.035, 0.12, -hw, hw, W);
  bx(f, -0.14, 0.14, 0.07, 0.105, -hw - 0.002, hw + 0.002, GLASS, WARM);
  bx(f, -0.02, 0.02, 0.12, 0.17, -0.004, 0.004, DARK); bx(f, -0.045, 0.045, 0.17, 0.178, -0.03, 0.03, STEEL);
}
function tramArticB(t: MeshBuilder, f: MeshBuilder): void { tram(t, f); }
type Body = 'box' | 'bulk' | 'tank' | 'logs' | 'flat' | 'cattle';
function truckBodyAt(t: MeshBuilder, f: MeshBuilder, l: MeshBuilder, body: Body, x0: number, x1: number, hw: number, y0: number): LoadSpec | void {
  const g = c('#c9ced4');
  if (body === 'box') bx(f, x0, x1, y0, y0 + 0.085, -hw, hw, g);
  else if (body === 'tank') { cylX(f, x0, x1, y0 + 0.045, 0, 0.048, c('#d6dce4'), 7); }
  else if (body === 'cattle') {
    bx(f, x0, x1, y0, y0 + 0.01, -hw, hw, DARK);
    for (let i = 0; i < 2; i++) { const y = y0 + 0.02 + i * 0.04; bx(f, x0, x1, y, y + 0.008, hw - 0.006, hw, WOOD); bx(f, x0, x1, y, y + 0.008, -hw, -hw + 0.006, WOOD); }
    bx(f, x0, x0 + 0.008, y0, y0 + 0.09, -hw, hw, WOOD);
  } else if (body === 'flat') { bx(f, x0, x1, y0, y0 + 0.012, -hw, hw, c('#5b4a3a')); return withLoad(l, x0 + 0.01, x1 - 0.01, -hw + 0.01, hw - 0.01, y0 + 0.012, 0.05); }
  else if (body === 'logs') {
    bx(f, x0, x1, y0, y0 + 0.012, -hw, hw, c('#5b4a3a'));
    for (let i = 0; i < 3; i++) cylX(f, x0 + 0.005, x1 - 0.005, y0 + 0.03 + (i === 2 ? 0.03 : 0), -0.025 + i * 0.025 - (i === 2 ? 0.025 : 0) , 0.014, c('#7b5a3a'), 5);
  } else { // bulk: open tipper
    bx(f, x0, x1, y0, y0 + 0.01, -hw, hw, c('#6e7378'));
    bx(f, x0, x1, y0, y0 + 0.07, -hw, -hw + 0.006, c('#6e7378')); bx(f, x0, x1, y0, y0 + 0.07, hw - 0.006, hw, c('#6e7378'));
    bx(f, x0, x0 + 0.006, y0, y0 + 0.07, -hw, hw, c('#6e7378')); bx(f, x1 - 0.006, x1, y0, y0 + 0.07, -hw, hw, c('#6e7378'));
    return withLoad(l, x0 + 0.01, x1 - 0.01, -hw + 0.008, hw - 0.008, y0 + 0.01, 0.055);
  }
}
function truck(body: Body): (t: MeshBuilder, f: MeshBuilder, l: MeshBuilder) => LoadSpec | void {
  return (t, f, l) => {
    const hw = 0.05; roadWheels(f, [-0.09, 0.07, 0.115], hw - 0.002);
    bx(f, -0.14, 0.14, 0.03, 0.045, -hw, hw, DARK);
    bx(t, 0.05, 0.14, 0.045, 0.115, -hw, hw, W); bx(f, 0.12, 0.141, 0.075, 0.105, -0.04, 0.04, GLASS);
    return truckBodyAt(t, f, l, body, -0.14, 0.045, hw, 0.045);
  };
}
function truckTractor(t: MeshBuilder, f: MeshBuilder): void {
  const hw = 0.05; roadWheels(f, [-0.04, 0.09], hw - 0.002); bx(f, -0.12, 0.12, 0.03, 0.045, -hw, hw, DARK);
  bx(t, 0.0, 0.12, 0.045, 0.115, -hw, hw, W); bx(f, 0.1, 0.121, 0.075, 0.105, -0.04, 0.04, GLASS); bx(f, -0.1, 0.0, 0.045, 0.06, -0.04, 0.04, STEEL);
}
function truckTrailer(tank: boolean): (t: MeshBuilder, f: MeshBuilder, l: MeshBuilder) => LoadSpec | void {
  return (t, f, l) => {
    const hw = 0.05; roadWheels(f, [-0.09, -0.055], hw - 0.002); bx(f, -0.14, 0.14, 0.03, 0.045, -hw, hw, DARK);
    return truckBodyAt(t, f, l, tank ? 'tank' : 'box', -0.14, 0.14, hw, 0.045);
  };
}
// ---------- animals ----------
function animal(f: MeshBuilder, x: number, z: number, len: number, body: RGB, horns = false, h = 0.07): void {
  bx(f, x - len / 2, x + len / 2, h, h + 0.05, z - 0.02, z + 0.02, body);
  bx(f, x + len / 2, x + len / 2 + 0.03, h + 0.03, h + 0.075, z - 0.014, z + 0.014, body);
  for (const dx of [-0.8, 0.8]) bx(f, x + dx * len / 2 - 0.005, x + dx * len / 2 + 0.005, 0, h, z - 0.014, z + 0.014, DARK);
  if (horns) bx(f, x + len / 2 + 0.02, x + len / 2 + 0.034, h + 0.07, h + 0.082, z - 0.026, z + 0.026, c('#e8e0c8'));
}
function cartBody(t: MeshBuilder, f: MeshBuilder, x0: number, x1: number): void {
  bx(f, x0, x1, 0.04, 0.05, -0.05, 0.05, WOOD);
  bx(f, x0, x1, 0.05, 0.085, -0.05, -0.043, WOOD); bx(f, x0, x1, 0.05, 0.085, 0.043, 0.05, WOOD); bx(f, x0, x0 + 0.007, 0.05, 0.085, -0.05, 0.05, WOOD);
  bx(t, x0 + 0.01, x1 - 0.005, 0.05, 0.056, -0.04, 0.04, W);
  for (const x of [(x0 + x1) / 2]) { wheel(f, x, 0.04, 0.05, 0.058, WOOD, 6); wheel(f, x, 0.04, -0.058, -0.05, WOOD, 6); }
}
function cartOx(t: MeshBuilder, f: MeshBuilder, l: MeshBuilder): LoadSpec {
  const ox = c('#7b5638'), ox2 = c('#a07a54');
  animal(f, 0.13, -0.025, 0.1, ox, true); animal(f, 0.13, 0.025, 0.1, ox2, true);
  bx(f, 0.02, 0.1, 0.075, 0.082, -0.03, 0.03, WOOD);
  cartBody(t, f, -0.14, 0.04);
  return withLoad(l, -0.13, 0.03, -0.038, 0.038, 0.056, 0.05);
}
function cartMule(t: MeshBuilder, f: MeshBuilder, l: MeshBuilder): LoadSpec {
  animal(f, 0, 0, 0.14, c('#8b7a66'), false, 0.08);
  bx(t, -0.05, 0.05, 0.13, 0.15, -0.04, 0.04, W); bx(f, -0.03, 0.03, 0.15, 0.16, -0.03, 0.03, WOOD);
  return withLoad(l, -0.04, 0.04, -0.045, 0.045, 0.13, 0.03);
}
function cartHorse(t: MeshBuilder, f: MeshBuilder): void {
  animal(f, 0.12, 0, 0.11, c('#5a3a24'), false, 0.08); bx(f, 0.0, 0.07, 0.085, 0.09, -0.03, 0.03, WOOD);
  bx(f, -0.15, 0.0, 0.035, 0.045, -0.05, 0.05, WOOD);
  bx(t, -0.14, -0.01, 0.045, 0.12, -0.048, 0.048, W); bx(f, -0.13, -0.02, 0.075, 0.1, -0.05, 0.05, GLASS);
  for (const x of [-0.1, -0.03]) { wheel(f, x, 0.036, 0.05, 0.058, DARK, 6); wheel(f, x, 0.036, -0.058, -0.05, DARK, 6); }
}
// ---------- ships ----------
function shipFerry(t: MeshBuilder, f: MeshBuilder): void {
  hull(f, -0.36, 0.36, 0.11, 0.0, 0.07, c('#f1f3f6'), c('#cfd4da'));
  bx(t, -0.3, 0.12, 0.07, 0.15, -0.085, 0.085, W); bx(f, -0.28, 0.1, 0.1, 0.13, -0.0865, 0.0865, GLASS);
  bx(f, -0.1, 0.0, 0.15, 0.2, -0.05, 0.05, WHITE); cylY(f, -0.2, 0, 0.15, 0.22, 0.025, c('#c0392b'));
}
function shipCargo(t: MeshBuilder, f: MeshBuilder): void {
  hull(f, -0.42, 0.42, 0.13, 0.0, 0.08, c('#2f3a46'), c('#4a5360'));
  bx(t, -0.38, -0.26, 0.08, 0.22, -0.1, 0.1, W); bx(f, -0.37, -0.27, 0.15, 0.18, -0.101, 0.101, GLASS);
  const cs = [c('#b3472f'), c('#2f6fd0'), c('#c9a227')];
  for (let i = 0; i < 4; i++) bx(f, -0.2 + i * 0.12, -0.1 + i * 0.12, 0.08, 0.14, -0.1, 0.1, cs[i % 3]);
}
function shipTanker(t: MeshBuilder, f: MeshBuilder): void {
  hull(f, -0.42, 0.42, 0.12, 0.0, 0.075, c('#8b2f25'), c('#3c4a56'));
  bx(t, -0.4, -0.3, 0.075, 0.2, -0.09, 0.09, W);
  for (let i = 0; i < 4; i++) cylX(f, -0.22 + i * 0.12, -0.14 + i * 0.12, 0.1, 0, 0.032, c('#9aa3ad'), 6);
  bx(f, -0.25, 0.28, 0.095, 0.103, -0.008, 0.008, DARK);
}
function shipHydro(t: MeshBuilder, f: MeshBuilder): void {
  hull(f, -0.3, 0.3, 0.07, 0.03, 0.08, c('#e8ecf0'), c('#cfd4da'));
  bx(t, -0.18, 0.08, 0.08, 0.15, -0.055, 0.055, W); bx(f, -0.16, 0.06, 0.1, 0.13, -0.0565, 0.0565, GLASS);
  bx(f, 0.1, 0.12, 0.0, 0.04, -0.09, 0.09, STEEL); bx(f, -0.2, -0.18, 0.0, 0.04, -0.09, 0.09, STEEL);
}
function shipRaft(t: MeshBuilder, f: MeshBuilder): void {
  for (let i = -2; i <= 2; i++) cylX(f, -0.2, 0.2, 0.025, i * 0.04, 0.02, c('#8a6038'), 5);
  cylY(f, 0.02, 0, 0.04, 0.24, 0.008, c('#5a3a24'), 4);
  bx(t, -0.02, 0.0, 0.1, 0.22, -0.07, 0.07, W);
}
// ---------- aircraft ----------
function fuselage(t: MeshBuilder, f: MeshBuilder, L: number, r: number): void {
  cylX(t, -L / 2, L / 2, r, 0, r, W, 6);
  cylX(f, L / 2, L / 2 + r * 0.8, r, 0, r * 0.45, c('#cfd4da'), 5);
  bx(f, L / 2 - 0.04, L / 2, r + r * 0.3, r + r * 0.7, -r * 0.5, r * 0.5, GLASS);
}
function airProp(t: MeshBuilder, f: MeshBuilder): void {
  fuselage(t, f, 0.34, 0.028);
  bx(f, -0.04, 0.03, 0.026, 0.034, -0.2, 0.2, c('#cfd4da')); bx(t, -0.17, -0.12, 0.028, 0.034, -0.07, 0.07, W); bx(t, -0.17, -0.13, 0.03, 0.09, -0.004, 0.004, W);
  for (const z of [-0.1, 0.1]) { cylX(f, -0.04, 0.05, 0.03, z, 0.012, DARK, 4); bx(f, 0.05, 0.052, 0.005, 0.055, z - 0.045, z + 0.045, c('#444')); }
}
function airJet(t: MeshBuilder, f: MeshBuilder): void {
  fuselage(t, f, 0.5, 0.032);
  bx(f, -0.05, 0.06, 0.03, 0.037, -0.22, 0.22, c('#cfd4da')); bx(t, -0.27, -0.2, 0.034, 0.04, -0.09, 0.09, W); bx(t, -0.27, -0.2, 0.036, 0.12, -0.004, 0.004, W);
  for (const z of [-0.09, 0.09]) cylX(f, -0.03, 0.07, 0.015, z, 0.016, c('#8a9099'), 5);
}
function airWide(t: MeshBuilder, f: MeshBuilder): void {
  fuselage(t, f, 0.72, 0.042);
  bx(f, -0.05, 0.1, 0.04, 0.048, -0.3, 0.3, c('#cfd4da')); bx(t, -0.38, -0.3, 0.044, 0.05, -0.12, 0.12, W); bx(t, -0.38, -0.3, 0.046, 0.16, -0.005, 0.005, W);
  for (const z of [-0.2, -0.1, 0.1, 0.2]) cylX(f, -0.02, 0.1, 0.018, z, 0.02, c('#8a9099'), 5);
}
function airHeli(t: MeshBuilder, f: MeshBuilder): void {
  bx(t, -0.06, 0.07, 0.035, 0.1, -0.04, 0.04, W); bx(f, 0.06, 0.075, 0.055, 0.095, -0.03, 0.03, GLASS);
  bx(t, -0.22, -0.06, 0.07, 0.085, -0.008, 0.008, W); bx(t, -0.23, -0.2, 0.07, 0.12, -0.004, 0.004, W);
  bx(f, -0.05, 0.06, 0.015, 0.022, -0.045, -0.038, DARK); bx(f, -0.05, 0.06, 0.015, 0.022, 0.038, 0.045, DARK);
  bx(f, -0.01, 0.01, 0.1, 0.115, -0.01, 0.01, DARK);
}
function airEvtol(t: MeshBuilder, f: MeshBuilder): void {
  cylX(t, -0.08, 0.08, 0.05, 0, 0.035, W, 6, 0.05);
  bx(f, 0.06, 0.09, 0.05, 0.085, -0.03, 0.03, GLASS);
  for (const [x, z] of [[-0.1, -0.12], [-0.1, 0.12], [0.1, -0.12], [0.1, 0.12]]) { bx(f, Math.min(x, 0) - 0.01, Math.max(x, 0) + 0.01, 0.06, 0.066, z > 0 ? 0.01 : -0.016, z > 0 ? 0.016 : -0.01, DARK); cylY(f, x, z, 0.066, 0.075, 0.045, c('#9aa3ad'), 6); }
}

const ROTOR = (len: number): VehicleModel => build((_t, f) => { bx(f, -len, len, 0, 0.004, -0.008, 0.008, c('#15171a')); bx(f, -0.008, 0.008, 0, 0.004, -len, len, c('#15171a')); });
const SHADOW = build((_t, f) => { bx(f, -0.5, 0.5, 0, 0.001, -0.5, 0.5, c('#000000')); });
const HALO = build((_t, f) => {
  const k = c('#facc15'), a = 0.5, b = 0.5, w = 0.03;
  bx(f, -a, a, 0, 0.004, -b, -b + w, k); bx(f, -a, a, 0, 0.004, b - w, b, k); bx(f, -a, -a + w, 0, 0.004, -b, b, k); bx(f, a - w, a, 0, 0.004, -b, b, k);
});

const B: Record<Family, VehicleModel> = {} as any;
const SPEC: Record<Family, () => VehicleModel> = {
  loco_steam: () => build(locoSteam, 0, false, false, true), loco_diesel: () => build(locoDiesel, 0, false, false, true), loco_electric: () => build(locoElectric, 0, false, false, true), loco_metro: () => build(locoMetro, 0, false, false, true), loco_maglev: () => build(locoMaglev, 0, false, false, true),
  wag_pass: () => build(wagPass), wag_mail: () => build(wagMail), wag_hopper: () => build(wagHopper), wag_tank: () => build(wagTank), wag_flat: () => build(wagFlat), wag_box: () => build(wagBox), wag_cattle: () => build(wagCattle), wag_metro: () => build(wagPass),
  bus_city: () => build(busCity, 0, false, false, true), bus_express: () => build(busExpress, 0, false, false, true), bus_artic_a: () => build(busArticA, 0, false, false, true), bus_artic_b: () => build(busArticB), tram: () => build(tram, 0, false, false, true), tram_artic_b: () => build(tramArticB),
  truck_box: () => build(truck('box'), 0, false, false, true), truck_bulk: () => build(truck('bulk'), 0, false, false, true), truck_tank: () => build(truck('tank'), 0, false, false, true), truck_logs: () => build(truck('logs'), 0, false, false, true), truck_flat: () => build(truck('flat'), 0, false, false, true), truck_cattle: () => build(truck('cattle'), 0, false, false, true),
  truck_tractor: () => build(truckTractor, 0, false, false, true), truck_trailer: () => build(truckTrailer(false)), truck_trailer_tank: () => build(truckTrailer(true)),
  cart_ox: () => build(cartOx), cart_mule: () => build(cartMule), cart_horse: () => build(cartHorse),
  ship_ferry: () => build(shipFerry, 0, true), ship_cargo: () => build(shipCargo, 0, true), ship_tanker: () => build(shipTanker, 0, true), ship_hydrofoil: () => build(shipHydro, 0, true), ship_raft: () => build(shipRaft, 0, true),
  air_prop: () => build(airProp, 0, false, true), air_jet: () => build(airJet, 0, false, true), air_wide: () => build(airWide, 0, false, true), air_heli: () => build(airHeli, 0.115, false, true), air_evtol: () => build(airEvtol, 0.075, false, true),
};
export function vehicleModel(f: Family): VehicleModel { return B[f] || (B[f] = SPEC[f]()); }
export const ROTOR_MODEL = (): VehicleModel => ROTOR_M || (ROTOR_M = ROTOR(0.1));
let ROTOR_M: VehicleModel | null = null;
export const SHADOW_MODEL = SHADOW;
export const HALO_MODEL = HALO;
export function modelTriangles(m: VehicleModel): number {
  return ((m.tint ? m.tint.vertexCount : 0) + (m.fixed ? m.fixed.vertexCount : 0)) / 3;
}
