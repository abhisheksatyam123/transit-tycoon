import type { MeshData } from './types.js';

/** Growable triangle soup with flat normals and per-vertex colour (all typed arrays; no three.js). */
export class MeshBuilder {
  private pos: Float32Array;
  private nor: Float32Array;
  private col: Float32Array;
  n = 0;
  constructor(cap = 2048) {
    this.pos = new Float32Array(cap * 3); this.nor = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3);
  }
  private ensure(extra: number): void {
    const need = (this.n + extra) * 3;
    if (need <= this.pos.length) return;
    let c = this.pos.length;
    while (c < need) c *= 2;
    const g = (a: Float32Array): Float32Array => { const b = new Float32Array(c); b.set(a.subarray(0, this.n * 3)); return b; };
    this.pos = g(this.pos); this.nor = g(this.nor); this.col = g(this.col);
  }
  /** Triangle a,b,c; winding is flipped when its normal opposes (hx,hy,hz) so faces always point the intended way. */
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, r: number, g: number, b: number, hx = 0, hy = 1, hz = 0): void {
    let ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * hx + ny * hy + nz * hz < 0) {
      let t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; t = bz; bz = cz; cz = t;
      nx = -nx; ny = -ny; nz = -nz;
    }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.ensure(3);
    let o = this.n * 3;
    const P = this.pos, N = this.nor, C = this.col;
    P[o] = ax; P[o + 1] = ay; P[o + 2] = az; P[o + 3] = bx; P[o + 4] = by; P[o + 5] = bz; P[o + 6] = cx; P[o + 7] = cy; P[o + 8] = cz;
    for (let i = 0; i < 3; i++, o += 3) { N[o] = nx; N[o + 1] = ny; N[o + 2] = nz; C[o] = r; C[o + 1] = g; C[o + 2] = b; }
    this.n += 3;
  }
  /** Quad a,b,c,d (convex, in order). */
  quad(a: number[], b: number[], c: number[], d: number[], rgb: readonly number[], hx = 0, hy = 1, hz = 0): void {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], rgb[0], rgb[1], rgb[2], hx, hy, hz);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], rgb[0], rgb[1], rgb[2], hx, hy, hz);
  }
  finish(): MeshData {
    return { position: this.pos.slice(0, this.n * 3), normal: this.nor.slice(0, this.n * 3), color: this.col.slice(0, this.n * 3), vertexCount: this.n };
  }
}

/** Concatenate mesh data (triangle soup) into one. */
export function concatMeshData(parts: MeshData[]): MeshData {
  let n = 0; for (const p of parts) n += p.vertexCount;
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), color = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) { position.set(p.position, o); normal.set(p.normal, o); color.set(p.color, o); o += p.vertexCount * 3; }
  return { position, normal, color, vertexCount: n };
}
