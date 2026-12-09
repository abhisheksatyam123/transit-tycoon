/** Unit geometry for instanced kinds (base at y = 0, centred on x/z, 1 unit wide/deep/tall, +X is the long axis). */
import { MeshBuilder } from './meshBuilder.js';
import type { MeshData } from './types.js';

export function unitBox(rgb: readonly number[] = [1, 1, 1]): MeshData {
  const mb = new MeshBuilder(64);
  const x0 = -0.5, x1 = 0.5, z0 = -0.5, z1 = 0.5;
  const top = (k: number): readonly number[] => [rgb[0] * k, rgb[1] * k, rgb[2] * k];
  mb.quad([x0, 1, z0], [x1, 1, z0], [x1, 1, z1], [x0, 1, z1], top(1), 0, 1, 0);
  mb.quad([x0, 0, z1], [x1, 0, z1], [x1, 1, z1], [x0, 1, z1], top(0.9), 0, 0, 1);
  mb.quad([x0, 0, z0], [x1, 0, z0], [x1, 1, z0], [x0, 1, z0], top(0.9), 0, 0, -1);
  mb.quad([x1, 0, z0], [x1, 0, z1], [x1, 1, z1], [x1, 1, z0], top(0.85), 1, 0, 0);
  mb.quad([x0, 0, z0], [x0, 0, z1], [x0, 1, z1], [x0, 1, z0], top(0.85), -1, 0, 0);
  return mb.finish();
}

/** Tree: brown trunk box + two green cones (unit height 1, radius ~0.25). */
export function treeShape(sides = 6): MeshData {
  const mb = new MeshBuilder(256);
  const trunk = [0.36, 0.24, 0.12], leaf = [0.09, 0.3, 0.07], leaf2 = [0.12, 0.38, 0.09];
  const t = 0.04;
  mb.quad([-t, 0, t], [t, 0, t], [t, 0.2, t], [-t, 0.2, t], trunk, 0, 0, 1);
  mb.quad([-t, 0, -t], [t, 0, -t], [t, 0.2, -t], [-t, 0.2, -t], trunk, 0, 0, -1);
  mb.quad([t, 0, -t], [t, 0, t], [t, 0.2, t], [t, 0.2, -t], trunk, 1, 0, 0);
  mb.quad([-t, 0, -t], [-t, 0, t], [-t, 0.2, t], [-t, 0.2, -t], trunk, -1, 0, 0);
  const cone = (y0: number, y1: number, r: number, col: number[]): void => {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const mx = Math.cos((a0 + a1) / 2), mz = Math.sin((a0 + a1) / 2);
      mb.tri(Math.cos(a0) * r, y0, Math.sin(a0) * r, Math.cos(a1) * r, y0, Math.sin(a1) * r, 0, y1, 0, col[0], col[1], col[2], mx, 0.4, mz);
    }
  };
  cone(0.15, 0.72, 0.27, leaf);
  cone(0.5, 1, 0.19, leaf2);
  return mb.finish();
}

/** Column-major TRS matrix: scale (sx,sy,sz), rotation about +Y by `yaw`, translation (px,py,pz). Written at out[o..o+15]. */
export function composeTRS(out: Float32Array, o: number, px: number, py: number, pz: number, yaw: number, sx: number, sy: number, sz: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out[o] = c * sx; out[o + 1] = 0; out[o + 2] = -s * sx; out[o + 3] = 0;
  out[o + 4] = 0; out[o + 5] = sy; out[o + 6] = 0; out[o + 7] = 0;
  out[o + 8] = s * sz; out[o + 9] = 0; out[o + 10] = c * sz; out[o + 11] = 0;
  out[o + 12] = px; out[o + 13] = py; out[o + 14] = pz; out[o + 15] = 1;
}
