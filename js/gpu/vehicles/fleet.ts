/** All vehicle instances: one InstancedMesh per (model family, part) built lazily; filled each frame from the canvas renderer's segment lists. */
import { MeshLambertMaterial, type Group, type BufferGeometry } from 'three/webgpu';
import { InstancePool, geometryFrom, lambert, litLambert } from '../pools.js';
import { toLinear } from '../colors.js';
import { cargoColor } from '../../renderer/sprites/cargoColors.js';
import { familyOfSeg, type Family } from './families.js';
import { vehicleModel, ROTOR_MODEL, SHADOW_MODEL, HALO_MODEL, type VehicleModel } from './models.js';
import { poseOf, composePose, liveryOf, newPose, vehicleKindOf, type SegLike } from '../vehicleBuffer.js';
import type { HeightsLike, MeshData } from '../types.js';
import { inIsoView, type IsoView } from '../cull.js';

interface Slot {
  model: VehicleModel; t: InstancePool | null; f: InstancePool | null; l: InstancePool | null;
  n: number; nl: number; i: number; il: number; len: number; wid: number;
}
const WHITE = [1, 1, 1];

function bbox(m: VehicleModel): { len: number; wid: number } {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const d of [m.tint, m.fixed]) if (d) for (let i = 0; i < d.vertexCount; i++) {
    const x = d.position[i * 3], z = d.position[i * 3 + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { len: Math.max(0.1, x1 - x0), wid: Math.max(0.1, z1 - z0) };
}

export class VehicleFleet {
  private slots = new Map<string, Slot>();
  private mat = lambert();
  private litMat = litLambert();
  private shadowMat: MeshLambertMaterial;
  private prevAir = new Map<number, { x: number; y: number; ang: number }>();
  private pose = newPose();
  private fams: (Family | null)[] = [];
  stats = { vehicles: 0, instances: 0, families: 0, culled: 0 };
  /** road/rail vehicles keep a soft contact shadow (they no longer cast into the sun shadow map): blob scale vs the model footprint */
  blobShadows = true;

  constructor(private root: Group) {
    this.shadowMat = new MeshLambertMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  }

  private mk(d: MeshData | null, mat: MeshLambertMaterial): InstancePool | null {
    if (!d) return null;
    const p = new InstancePool(geometryFrom(d) as BufferGeometry, mat, this.root, 256, true);
    return p;
  }
  private slot(key: string, model: VehicleModel, shadow = false): Slot {
    let s = this.slots.get(key);
    if (s) return s;
    const bb = bbox(model);
    s = { model, t: this.mk(model.tint, shadow ? this.shadowMat : this.mat), f: this.mk(model.fixed, shadow ? this.shadowMat : this.litMat), l: this.mk(model.load ? model.load.mesh : null, this.mat), n: 0, nl: 0, i: 0, il: 0, len: bb.len, wid: bb.wid };
    this.slots.set(key, s);
    this.stats.families = this.slots.size;
    return s;
  }

  /** `lists`: bucket arrays + airSegs. */
  update(lists: SegLike[][], hs: HeightsLike, frame: number, selV: number | null | undefined, view: IsoView | null = null): void {
    for (const s of this.slots.values()) { s.n = 0; s.nl = 0; s.i = 0; s.il = 0; }
    const fams = this.fams; let n = 0, culled = 0;
    for (const l of lists) for (const s of l) {
      // off-screen segments (the canvas collect margin is a rotated bounding box ~5x the screen) are neither filled nor uploaded
      if (view && !(selV != null && s._vid === selV) && !inIsoView(s._rx !== undefined ? s._rx : s.x, s._ry !== undefined ? s._ry : s.y, view)) { fams[n++] = null; culled++; continue; }
      const f = familyOfSeg(s);
      fams[n++] = f;
      const sl = this.slot(f, vehicleModel(f));
      sl.n++;
      if (sl.model.load && (s.fill ?? (s.loaded ? 1 : 0)) > 0) sl.nl++;
      if (sl.model.rotorY) this.slot('rotor', ROTOR_MODEL()).n++;
      if (sl.model.air || (this.blobShadows && s.part !== 'ship')) this.slot('shadow', SHADOW_MODEL, true).n++;
      if (selV != null && s._vid === selV) this.slot('halo', HALO_MODEL).n++;
    }
    fams.length = n;
    // buffers
    const buf = new Map<Slot, { t: { mat: Float32Array; col: Float32Array } | null; f: { mat: Float32Array; col: Float32Array } | null; l: { mat: Float32Array; col: Float32Array } | null }>();
    for (const sl of this.slots.values()) buf.set(sl, { t: sl.t ? sl.t.buffers(sl.n) : null, f: sl.f ? sl.f.buffers(sl.n) : null, l: sl.l ? sl.l.buffers(sl.nl) : null });
    const p = this.pose, seen = new Set<number>();
    let k = 0;
    const rotor = this.slots.get('rotor'), shadow = this.slots.get('shadow'), halo = this.slots.get('halo');
    for (const l of lists) for (const s of l) {
      const fam = fams[k++] as Family | null;
      if (!fam) continue;
      const sl = this.slot(fam, vehicleModel(fam)), b = buf.get(sl)!;
      if (s.part === 'aircraft') this.airHeading(s, seen);
      poseOf(s, hs, frame, p);
      const i = sl.i++;
      const body = b.t || b.f!;
      composePose(body.mat, i * 16, p.px, p.py, p.pz, p.yaw, p.pitch, p.roll, 1, 1, 1);
      if (b.t && b.f) b.f.mat.set(b.t.mat.subarray(i * 16, i * 16 + 16), i * 16);
      if (b.t) { const c = liveryOf(s, fam); b.t.col[i * 3] = c[0]; b.t.col[i * 3 + 1] = c[1]; b.t.col[i * 3 + 2] = c[2]; }
      if (b.f) { b.f.col[i * 3] = 1; b.f.col[i * 3 + 1] = 1; b.f.col[i * 3 + 2] = 1; }
      const fill = s.fill ?? (s.loaded ? 1 : 0);
      if (sl.model.load && b.l && fill > 0) {
        const q = Math.max(0.25, Math.round(Math.max(0, Math.min(1, fill)) * 4) / 4), j = sl.il++;
        composePose(b.l.mat, j * 16, p.px, p.py, p.pz, p.yaw, p.pitch, p.roll, 1, sl.model.load.h * q, 1, sl.model.load.y0);
        const cc = toLinear(cargoColor(s.cargoId || ''));
        b.l.col[j * 3] = cc[0]; b.l.col[j * 3 + 1] = cc[1]; b.l.col[j * 3 + 2] = cc[2];
      }
      if (sl.model.rotorY && rotor) {
        const rb = buf.get(rotor)!, j = rotor.i++;
        composePose(rb.f!.mat, j * 16, p.px, p.py + sl.model.rotorY, p.pz, (frame * 0.9 + (s._vid || 0)) % 6.2832, 0, 0, 1, 1, 1);
        rb.f!.col[j * 3] = 1; rb.f!.col[j * 3 + 1] = 1; rb.f!.col[j * 3 + 2] = 1;
      }
      if (sl.model.air && shadow) {
        const sb = buf.get(shadow)!, j = shadow.i++, a = Math.max(0, Math.min(1, s._alt || 0));
        const sc = 1 - a * 0.25;
        composePose(sb.t ? sb.t.mat : sb.f!.mat, j * 16, p.px, p.ground + 0.02, p.pz, p.yaw, 0, 0, sl.len * sc, 1, sl.wid * sc);
      } else if (!sl.model.air && this.blobShadows && s.part !== 'ship' && shadow) {
        // contact shadow lying on the road/rail (follows the slope pitch)
        const sb = buf.get(shadow)!, j = shadow.i++;
        composePose(sb.t ? sb.t.mat : sb.f!.mat, j * 16, p.px, p.py - 0.012, p.pz, p.yaw, p.pitch, 0, sl.len * 1.05, 1, sl.wid * 1.05);
      }
      if (halo && selV != null && s._vid === selV) {
        const hb = buf.get(halo)!, j = halo.i++;
        composePose(hb.f!.mat, j * 16, p.px, p.py + 0.01, p.pz, p.yaw, p.pitch, p.roll, sl.len + 0.08, 1, sl.wid + 0.08);
        hb.f!.col[j * 3] = 1; hb.f!.col[j * 3 + 1] = 1; hb.f!.col[j * 3 + 2] = 1;
      }
    }
    if (this.prevAir.size > seen.size) for (const id of this.prevAir.keys()) if (!seen.has(id)) this.prevAir.delete(id);
    let inst = 0;
    for (const sl of this.slots.values()) { sl.t?.commit(sl.n); sl.f?.commit(sl.n); sl.l?.commit(sl.nl); inst += sl.n; }
    this.stats.vehicles = n - culled; this.stats.culled = culled; this.stats.instances = inst;
  }

  /** aircraft heading from movement since the last frame (layers/air.js airHeading), else the dir bit */
  private airHeading(s: SegLike, seen: Set<number>): void {
    const id = s._vid as number; seen.add(id);
    const pv = this.prevAir.get(id);
    if (pv) {
      const dx = s.x - pv.x, dy = s.y - pv.y;
      if (dx * dx + dy * dy > 1e-8) { pv.ang = Math.atan2(dy, dx); }
      pv.x = s.x; pv.y = s.y;
      s._gang = pv.ang;
    } else {
      this.prevAir.set(id, { x: s.x, y: s.y, ang: ({ 2: 0, 4: Math.PI / 2, 8: Math.PI, 1: -Math.PI / 2 } as any)[s.dir ?? 2] ?? 0 });
    }
  }
}
export { vehicleKindOf };
