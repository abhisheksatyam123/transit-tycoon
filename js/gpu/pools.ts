import { BufferGeometry, BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, type Object3D } from 'three/webgpu';
import { attribute, float, instanceColor, max, mix, vec3, vec4 } from 'three/tsl';
import { nightGlow } from './world/uniforms.js';
import type { InstanceData, MeshData } from './types.js';

export function geometryFrom(d: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(d.position, 3)); // no copy
  g.setAttribute('normal', new BufferAttribute(d.normal, 3)); // no copy
  g.setAttribute('color', new BufferAttribute(d.color, 3)); // no copy
  if (d.tw) g.setAttribute('tw', new Float32BufferAttribute(d.tw, 1));
  if (d.ec) g.setAttribute('ec', new Float32BufferAttribute(d.ec, 3));
  if (d.em) g.setAttribute('em', new Float32BufferAttribute(d.em, 1));
  return g;
}

export function lambert(): MeshLambertMaterial { return new MeshLambertMaterial({ vertexColors: true }); }

/** Material for models with per-vertex 'tw' (instance-colour weight) and 'em' (night emissive) attributes: the instance colour only
 *  tints vertices with tw=1 (walls), roofs/glass keep their fixed vertex colour; em=1 vertices (windows) glow with nightGlow. */
/** brightness balance of static objects vs the canvas renderer (mean luma / tree tile probe) */
const OBJECT_GAIN = 1.3;
export function partLambert(): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true }) as any;
  // three multiplies colourNode * vertexColor * instanceColor afterwards; cancel the instance colour where tw = 0
  m.colorNode = vec4(mix(vec3(1).div(max(instanceColor, 0.03)), vec3(1), attribute('tw', 'float')).mul(OBJECT_GAIN), 1);
  m.emissiveNode = vec3(1, 0.82, 0.45).mul(nightGlow).mul(attribute('em', 'float'));
  return m;
}

/** Tree canopies: partLambert plus a self-colour ambient lift (a cheap stand-in for the canvas renderer's flat, shadowless foliage) so dense forests
 *  are not far darker than the canvas look; the lift fades out at night and does not touch the ground. */
export const TREE_LIFT = Number(new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('gpuTreeLift') ?? 0.3);
/** flat bluish-green fill (linear rgb) lifting the shaded side of canopies like the canvas sprites' pale foliage */
const fillQ = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('gpuTreeFill');
export const TREE_FILL: number[] = fillQ ? fillQ.split(',').map(Number) : [0.018, 0.022, 0.05];
export function treeLambert(): MeshLambertMaterial {
  const m = partLambert() as any;
  const day = float(1).sub(nightGlow);
  m.emissiveNode = attribute('color', 'vec3').mul(instanceColor).mul(day).mul(TREE_LIFT)
    .add(vec3(TREE_FILL[0], TREE_FILL[1], TREE_FILL[2]).mul(day).mul(attribute('tw', 'float')))
    .add(vec3(1, 0.82, 0.45).mul(nightGlow).mul(attribute('em', 'float')));
  return m;
}

/** Material for vehicle fixed parts carrying a per-vertex 'ec' emissive colour (windows, head/tail lights), lit by nightGlow. */
export function litLambert(): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true }) as any;
  m.emissiveNode = attribute('ec', 'vec3').mul(nightGlow);
  return m;
}

/** One InstancedMesh (= one draw call) whose instance buffers are refilled from a list of per-chunk InstanceData. */
export class InstancePool {
  mesh: InstancedMesh;
  private cap: number;
  private forceNext = true;
  constructor(private geo: BufferGeometry, private mat: MeshLambertMaterial, private parent: Object3D, cap = 4096, private noCast = false, private noReceive = false) {
    this.cap = cap;
    this.mesh = this.make(cap);
  }
  private make(cap: number): InstancedMesh {
    const m = new InstancedMesh(this.geo, this.mat, cap);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.frustumCulled = false;
    if (this.noCast) m.userData.noCast = true; // never rendered into the shadow map (vehicles, decals)
    if (this.noReceive) m.userData.noReceive = true; // no shadow-map lookups (dense tree canopies: self-shadowing made forests far darker than canvas)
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
