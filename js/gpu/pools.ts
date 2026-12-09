import { BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, type Object3D } from 'three/webgpu';
import type { InstanceData, MeshData } from './types.js';

export function geometryFrom(d: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(d.position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(d.normal, 3));
  g.setAttribute('color', new Float32BufferAttribute(d.color, 3));
  return g;
}

export function lambert(): MeshLambertMaterial { return new MeshLambertMaterial({ vertexColors: true }); }

/** One InstancedMesh (= one draw call) whose instance buffers are refilled from a list of per-chunk InstanceData. */
export class InstancePool {
  mesh: InstancedMesh;
  private cap: number;
  private forceNext = true;
  constructor(private geo: BufferGeometry, private mat: MeshLambertMaterial, private parent: Object3D, cap = 4096) {
    this.cap = cap;
    this.mesh = this.make(cap);
  }
  private make(cap: number): InstancedMesh {
    const m = new InstancedMesh(this.geo, this.mat, cap);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.frustumCulled = false;
    m.count = 0;
    this.parent.add(m);
    return m;
  }
  private grow(need: number): void {
    let c = this.cap; while (c < need) c *= 2;
    this.parent.remove(this.mesh); this.mesh.dispose();
    this.cap = c; this.mesh = this.make(c);
  }
  /** Replace the contents with the concatenation of `parts`. */
  fill(parts: InstanceData[]): void {
    let n = 0; for (const p of parts) n += p.count;
    if (n > this.cap) this.grow(n);
    const mat = this.mesh.instanceMatrix.array as Float32Array, col = (this.mesh.instanceColor as InstancedBufferAttribute).array as Float32Array;
    let o = 0;
    for (const p of parts) { mat.set(p.matrices, o * 16); col.set(p.colors, o * 3); o += p.count; }
    this.commit(n);
  }
  /** Direct writer for per-frame data (vehicles): returns the buffers; call commit(n) afterwards. */
  buffers(need: number): { mat: Float32Array; col: Float32Array } {
    if (need > this.cap) this.grow(need);
    return { mat: this.mesh.instanceMatrix.array as Float32Array, col: (this.mesh.instanceColor as InstancedBufferAttribute).array as Float32Array };
  }
  /** Publish the first n instances; uploads only that range (and nothing when it is empty both before and now). */
  commit(n: number): void {
    const m = this.mesh;
    if (n === 0 && m.count === 0 && !this.forceNext) return;
    this.forceNext = false;
    m.count = n;
    const col = m.instanceColor as InstancedBufferAttribute;
    m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
    col.clearUpdateRanges(); col.addUpdateRange(0, n * 3); col.needsUpdate = true;
  }
}
