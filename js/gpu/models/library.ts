/** Procedural low-poly model library: id -> unit-footprint mesh (x,z in [-0.5,0.5], base y=0). Wall-ish vertex colours are near white so the
 *  per-instance colour acts as the tint/livery; roofs/props carry their own colour (multiplied by the tint). */
import { Mb, C, mul, type RGB } from './builder.js';
import type { MeshData } from '../types.js';

const W = C('#f2efe8'), WIN = C('#33465c'), ROOF = [1, 0.55, 0.42] as RGB, ROOF2 = C('#7a7f88'), WOOD = C('#8a6a45'), DARK = C('#3b3d44');
const CONC = C('#b8b8b4'), STEEL = C('#9aa3ad'), RUST = C('#a0522d'), STONE = C('#8c8780'), THATCH = C('#c9a850'), LOG = C('#7a5532'), GRASS = C('#6c9a45');
const BRICK = C('#b5654a'), TANK = C('#d7dadd'), COAL = C('#2b2b2e'), GLASS = C('#7fa6c4');

const stack = (b: Mb, x: number, z: number, r: number, h: number, c: RGB = BRICK): void => { b.cyl(x, z, r, 0, h, c, 6, true, r * 0.8); b.cyl(x, z, r * 0.82, h, h + 0.03, DARK, 6); };
const tankAt = (b: Mb, x: number, z: number, r: number, h: number, c: RGB = TANK): void => { b.cyl(x, z, r, 0, h, c, 8); };
const hut = (b: Mb, x: number, z: number, r: number, h: number): void => { b.cyl(x, z, r, 0, h * 0.5, WOOD, 6, false); b.cone(x, z, r * 1.25, h * 0.45, h, THATCH, 6); };
const tent = (b: Mb, x: number, z: number, s: number, c: RGB): void => { b.gable(x - s, z - s * 0.8, x + s, z + s * 0.8, 0, s * 1.3, c, false); };
const logs = (b: Mb, x: number, z: number, n: number): void => { for (let i = 0; i < n; i++) b.box(x - 0.14, 0, z + i * 0.06 - 0.03, x + 0.14, 0.05 + (i & 1) * 0.05, z + i * 0.06 + 0.02, LOG); };
const ground = (b: Mb, c: RGB, y = 0.01): void => { b.plate(-0.5, -0.5, 0.5, 0.5, y, c); };

export const TREE_KINDS = ['broadleaf', 'conifer', 'birch', 'poplar', 'palm', 'cactus', 'toy'] as const;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
const LEAF: Record<string, string> = { spring: '#86c64e', summer: '#60a042', autumn: '#c88430', winter: '#687856' };
const FOLIAGE_TINT: RGB = [1.7, 1.8, 1.3];
function tree(kind: string, season: string): MeshData {
  // foliage tint: the hemisphere/ACES grade turns green leaves grey-blue (mean forest tile 121,133,126 vs canvas 122,140,120): push green up, blue down
  const ft = (c: RGB): RGB => [c[0] * FOLIAGE_TINT[0], c[1] * FOLIAGE_TINT[1], c[2] * FOLIAGE_TINT[2]];
  const b = new Mb(), leaf = ft(C(LEAF[season] || LEAF.summer)), conif = ft(C(season === 'winter' ? '#44603f' : '#3f7f37')), trunk = C('#5b3d22');
  b.allTint = true;
  const snow = season === 'winter';
  switch (kind) {
    case 'conifer': b.box(-0.03, 0, -0.03, 0.03, 0.2, 0.03, trunk).cone(0, 0, 0.3, 0.12, 0.6, conif, 6).cone(0, 0, 0.22, 0.4, 0.82, mul(conif, 1.1), 6).cone(0, 0, 0.14, 0.65, 1, mul(conif, 1.2), 6); if (snow) b.cone(0, 0, 0.1, 0.8, 1, [0.9, 0.92, 0.95], 6); break;
    case 'birch': b.cyl(0, 0, 0.03, 0, 0.5, C('#d8d5cc'), 5).cyl(0, 0.02, 0.2, 0.35, 0.8, mul(leaf, 1.15), 6, true, 0.12).cone(0, 0, 0.14, 0.75, 1, mul(leaf, 1.2), 6); break;
    case 'poplar': b.box(-0.03, 0, -0.03, 0.03, 0.2, 0.03, trunk).cyl(0, 0, 0.16, 0.15, 0.85, mul(leaf, 0.9), 6, true, 0.1).cone(0, 0, 0.1, 0.8, 1, mul(leaf, 0.95), 6); break;
    case 'palm': b.cyl(0, 0, 0.04, 0, 0.7, C('#8a6a40'), 5, false, 0.025); for (let i = 0; i < 5; i++) { const a = i * 1.2566; b.mb.tri(0, 0.72, 0, Math.cos(a) * 0.4, 0.55, Math.sin(a) * 0.4, Math.cos(a + 0.4) * 0.3, 0.6, Math.sin(a + 0.4) * 0.3, 0.2, 0.55, 0.2, 0, 1, 0); } break;
    case 'cactus': b.cyl(0, 0, 0.07, 0, 0.7, C('#4e8a4a'), 6).box(0.07, 0.3, -0.03, 0.2, 0.37, 0.03, C('#4e8a4a')).box(0.17, 0.3, -0.03, 0.23, 0.55, 0.03, C('#4e8a4a')); break;
    case 'toy': b.box(-0.04, 0, -0.04, 0.04, 0.3, 0.04, C('#e8a0c0')).cyl(0, 0, 0.25, 0.3, 0.95, C('#f46fa8'), 8, true, 0.2); break;
    default: b.cyl(0, 0, 0.035, 0, 0.35, trunk, 5, false).cyl(0, 0, 0.3, 0.25, 0.65, leaf, 7, true, 0.26).cone(0, 0, 0.24, 0.6, 1, mul(leaf, 1.12), 7); if (snow) b.cone(0, 0, 0.12, 0.88, 1, [0.9, 0.92, 0.95], 6);
  }
  return b.done();
}

// ---- houses / generic city blocks (height param = instance y scale; body height 1) ----
const house = (v: 'cottage' | 'pitched' | 'flat' | 'block' | 'tower' | 'row'): MeshData => {
  const b = new Mb();
  if (v === 'cottage') { b.box(-0.4, 0, -0.32, 0.4, 0.55, 0.32, W).gable(-0.46, -0.38, 0.46, 0.38, 0.55, 1, ROOF).box(0.18, 0.5, 0.05, 0.28, 0.85, 0.15, BRICK).windows(-0.4, -0.32, 0.4, 0.32, 0.12, 0.45, 1, WIN, 2); }
  else if (v === 'pitched') { b.box(-0.42, 0, -0.34, 0.42, 0.62, 0.34, W).gable(-0.48, -0.4, 0.48, 0.4, 0.62, 1, ROOF, false).windows(-0.42, -0.34, 0.42, 0.34, 0.08, 0.58, 2, WIN); }
  else if (v === 'row') { for (let i = -1; i <= 1; i++) b.box(i * 0.32 - 0.15, 0, -0.36, i * 0.32 + 0.15, 0.62 + (i & 1) * 0.04, 0.36, mul(W, 0.95 + i * 0.03)).gable(i * 0.32 - 0.17, -0.38, i * 0.32 + 0.17, 0.38, 0.62, 0.9, ROOF, false); b.windows(-0.47, -0.36, 0.47, 0.36, 0.1, 0.58, 2, WIN, 2); }
  else if (v === 'flat') { b.box(-0.44, 0, -0.38, 0.44, 0.9, 0.38, W).box(-0.46, 0.9, -0.4, 0.46, 1, 0.4, ROOF2).windows(-0.44, -0.38, 0.44, 0.38, 0.05, 0.88, 3, WIN); }
  else if (v === 'block') { b.box(-0.44, 0, -0.4, 0.44, 0.94, 0.4, W).box(-0.46, 0.94, -0.42, 0.46, 1, 0.42, ROOF2).box(0.1, 1, 0.05, 0.3, 1.05, 0.25, STEEL).windows(-0.44, -0.4, 0.44, 0.4, 0.05, 0.92, 5, WIN); }
  else { b.box(-0.38, 0, -0.34, 0.38, 0.9, 0.34, W).box(-0.3, 0.9, -0.26, 0.3, 1, 0.26, mul(W, 0.9)).box(-0.04, 1, -0.04, 0.04, 1.08, 0.04, STEEL).windows(-0.38, -0.34, 0.38, 0.34, 0.04, 0.88, 8, WIN); }
  return b.done();
};

// ---- city building archetypes ----
function cb(kind: string): MeshData {
  const b = new Mb();
  switch (kind) {
    case 'apts': b.box(-0.42, 0, -0.38, 0.42, 1, 0.38, W).box(-0.44, 1, -0.4, 0.44, 1.03, 0.4, ROOF2).windows(-0.42, -0.38, 0.42, 0.38, 0.04, 0.96, 6, WIN); break;
    case 'tower': b.box(-0.36, 0, -0.36, 0.36, 0.86, 0.36, W).box(-0.28, 0.86, -0.28, 0.28, 0.96, 0.28, mul(W, 0.9)).box(-0.015, 0.96, -0.015, 0.015, 1.1, 0.015, STEEL).windows(-0.36, -0.36, 0.36, 0.36, 0.03, 0.84, 9, GLASS); break;
    case 'office': b.box(-0.4, 0, -0.35, 0.4, 0.92, 0.35, mul(W, 0.95)).box(-0.3, 0.92, -0.25, 0.3, 1, 0.25, ROOF2).windows(-0.4, -0.35, 0.4, 0.35, 0.03, 0.9, 8, GLASS); break;
    case 'shop': b.box(-0.44, 0, -0.38, 0.44, 0.7, 0.38, W).box(-0.46, 0.7, -0.4, 0.46, 0.78, 0.4, ROOF2).box(-0.44, 0.3, 0.38, 0.44, 0.34, 0.5, C('#c0392b')).windows(-0.44, -0.38, 0.44, 0.38, 0.08, 0.28, 1, GLASS, 2); break;
    case 'mall': b.box(-0.46, 0, -0.42, 0.46, 0.6, 0.42, W).box(-0.2, 0.6, -0.2, 0.2, 0.9, 0.2, GLASS).box(-0.47, 0.6, -0.43, 0.47, 0.65, 0.43, ROOF2).windows(-0.46, -0.42, 0.46, 0.42, 0.1, 0.5, 1, WIN); break;
    case 'civic': b.box(-0.44, 0, -0.34, 0.44, 0.6, 0.34, W).box(-0.38, 0, 0.34, 0.38, 0.5, 0.46, mul(W, 0.95)).gable(-0.46, -0.36, 0.46, 0.36, 0.6, 0.75, ROOF2).box(-0.07, 0.6, -0.07, 0.07, 1.1, 0.07, W).pyramid(-0.09, -0.09, 0.09, 0.09, 1.1, 1.3, ROOF).windows(-0.44, -0.34, 0.44, 0.34, 0.1, 0.55, 2, WIN); break;
    case 'school': b.box(-0.46, 0, -0.26, 0.46, 0.55, 0.26, BRICK).box(-0.2, 0, 0.26, 0.2, 0.55, 0.4, BRICK).gable(-0.48, -0.28, 0.48, 0.28, 0.55, 0.8, ROOF2).windows(-0.46, -0.26, 0.46, 0.26, 0.1, 0.5, 2, WIN); break;
    case 'hospital': b.box(-0.42, 0, -0.36, 0.42, 0.9, 0.36, W).box(-0.06, 0.9, -0.2, 0.06, 1, 0.2, C('#d03030')).box(-0.2, 0.9, -0.06, 0.2, 1, 0.06, C('#d03030')).windows(-0.42, -0.36, 0.42, 0.36, 0.05, 0.86, 5, WIN); break;
    case 'park': ground(b, GRASS); b.plate(-0.1, -0.5, 0.1, 0.5, 0.02, C('#d9c9a0')).plate(-0.5, -0.1, 0.5, 0.1, 0.02, C('#d9c9a0')).cyl(0, 0, 0.12, 0.02, 0.06, C('#7aa6c8'), 8); for (const [x, z] of [[-0.3, -0.3], [0.32, -0.28], [-0.28, 0.3], [0.3, 0.32]]) b.cyl(x, z, 0.03, 0.02, 0.2, C('#5b3d22'), 4, false).cone(x, z, 0.14, 0.18, 0.5, C('#4f8c34'), 6); break;
    case 'culture': b.box(-0.44, 0, -0.4, 0.44, 0.55, 0.4, W).cyl(0, 0, 0.26, 0.55, 0.8, mul(W, 0.95), 10, true, 0.22).cone(0, 0, 0.2, 0.8, 1, C('#5f8f9a'), 10).box(-0.4, 0, 0.4, 0.4, 0.5, 0.46, mul(W, 0.9)); break;
    case 'stadium': b.cyl(0, 0, 0.46, 0, 0.5, W, 12, false).cyl(0, 0, 0.3, 0.02, 0.05, GRASS, 12).cyl(0, 0, 0.47, 0.5, 0.52, ROOF2, 12, false, 0.38).box(-0.5, 0, -0.04, -0.46, 0.9, 0.04, STEEL); break;
    case 'hotel': b.box(-0.4, 0, -0.34, 0.4, 0.9, 0.34, W).box(-0.42, 0.9, -0.36, 0.42, 0.96, 0.36, C('#8f5a3c')).box(-0.2, 0, 0.34, 0.2, 0.2, 0.46, C('#c9932c')).windows(-0.4, -0.34, 0.4, 0.34, 0.2, 0.86, 5, WIN); break;
    case 'market': ground(b, C('#9a8d78')); for (let i = -1; i <= 1; i++) { b.box(i * 0.3 - 0.02, 0, -0.3, i * 0.3 + 0.02, 0.3, -0.26, WOOD); b.gable(i * 0.3 - 0.14, -0.32, i * 0.3 + 0.14, -0.0, 0.3, 0.42, [C('#c0392b'), C('#2e86c1'), C('#d4ac0d')][i + 1], false); b.box(i * 0.3 - 0.1, 0, 0.1, i * 0.3 + 0.1, 0.12, 0.3, WOOD); } break;
    case 'shed': b.box(-0.44, 0, -0.34, 0.44, 0.5, 0.34, W).gable(-0.46, -0.36, 0.46, 0.36, 0.5, 0.72, ROOF2).box(-0.15, 0, 0.34, 0.15, 0.3, 0.36, DARK); break;
    case 'factory': b.box(-0.45, 0, -0.35, 0.3, 0.5, 0.35, W).gable(-0.47, -0.37, 0.32, 0.37, 0.5, 0.65, ROOF2).box(0.32, 0, -0.2, 0.46, 0.8, 0.2, mul(W, 0.9)); stack(b, -0.3, -0.2, 0.06, 1); stack(b, -0.1, -0.2, 0.05, 0.85); break;
    case 'silo': for (let i = 0; i < 3; i++) { tankAt(b, -0.28 + i * 0.28, -0.1, 0.12, 0.9); b.cone(-0.28 + i * 0.28, -0.1, 0.12, 0.9, 1, STEEL, 8); } b.box(-0.45, 0, 0.18, 0.45, 0.3, 0.42, W); break;
    case 'tanks': for (const [x, z] of [[-0.25, -0.22], [0.2, -0.25], [-0.2, 0.25], [0.25, 0.2]]) tankAt(b, x, z, 0.19, 0.55); b.plate(-0.5, -0.5, 0.5, 0.5, 0.01, C('#7a7a72')); break;
    case 'mine': b.box(-0.45, 0, -0.1, -0.1, 0.35, 0.4, mul(W, 0.9)); b.box(0.0, 0, -0.3, 0.06, 0.9, -0.24, STEEL).box(0.3, 0, -0.3, 0.36, 0.9, -0.24, STEEL).box(0.0, 0.85, -0.3, 0.36, 0.9, -0.24, STEEL).cyl(0.18, -0.27, 0.1, 0.7, 0.8, DARK, 8).cone(0.3, 0.3, 0.3, 0, 0.35, COAL, 7); break;
    case 'plant': b.box(-0.44, 0, -0.3, 0.2, 0.45, 0.3, W).cyl(0.32, 0.0, 0.15, 0, 0.8, CONC, 10, true, 0.1); stack(b, -0.3, -0.1, 0.06, 1); stack(b, -0.1, -0.1, 0.06, 1); break;
    case 'solar': ground(b, C('#8a9a70'), 0.005); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.mb.quad([-0.45 + j * 0.46, 0.08, -0.4 + i * 0.3], [-0.05 + j * 0.46, 0.08, -0.4 + i * 0.3], [-0.05 + j * 0.46, 0.2, -0.2 + i * 0.3], [-0.45 + j * 0.46, 0.2, -0.2 + i * 0.3], C('#274b7a'), 0, 1, 0.5); break;
    case 'wind': b.cyl(0, 0, 0.05, 0, 0.85, W, 6, true, 0.03).box(-0.06, 0.85, -0.04, 0.06, 0.92, 0.04, W); for (let i = 0; i < 3; i++) { const a = i * 2.094; b.mb.tri(Math.cos(a) * 0.04, 0.88 + Math.sin(a) * 0.04, 0.05, -Math.cos(a) * 0.04, 0.88 - Math.sin(a) * 0.04, 0.05, -Math.sin(a) * 0.5, 0.88 + Math.cos(a) * 0.5, 0.05, 0.95, 0.95, 0.95, 0, 0, 1); } break;
    case 'tech': b.box(-0.44, 0, -0.38, 0.44, 0.55, 0.38, mul(W, 0.9)).box(0.1, 0.55, 0.0, 0.34, 0.7, 0.25, STEEL).cyl(-0.25, 0, 0.12, 0.55, 0.65, STEEL, 8).windows(-0.44, -0.38, 0.44, 0.38, 0.1, 0.5, 1, GLASS); break;
    case 'farm': b.box(-0.4, 0, -0.3, 0.1, 0.4, 0.3, C('#a8402d')).gable(-0.42, -0.32, 0.12, 0.32, 0.4, 0.65, C('#6b5d52')); tankAt(b, 0.3, -0.15, 0.1, 0.7); b.cone(0.3, -0.15, 0.1, 0.7, 0.85, STEEL, 8); break;
    case 'greenhouse': b.box(-0.44, 0, -0.34, 0.44, 0.3, 0.34, C('#bfe0d0')).gable(-0.44, -0.34, 0.44, 0.34, 0.3, 0.55, C('#cfeee0')); break;
    case 'obs': b.cyl(0, 0, 0.2, 0, 0.6, W, 8).cyl(0, 0, 0.22, 0.6, 0.85, STEEL, 10, true, 0.18).cone(0, 0, 0.18, 0.85, 1, C('#7aa0c0'), 8); break;
    case 'yard': ground(b, C('#8d8a80')); for (let i = 0; i < 4; i++) b.box(-0.42 + (i % 2) * 0.45, 0, -0.4 + (i >> 1) * 0.5, -0.05 + (i % 2) * 0.45, 0.22 + (i & 1) * 0.1, 0.0 + (i >> 1) * 0.5 - 0.02, [C('#c0392b'), C('#2e86c1'), C('#d4ac0d'), C('#3b7c54')][i]); break;
    case 'watertower': b.box(-0.2, 0, -0.2, -0.16, 0.6, -0.16, STEEL).box(0.16, 0, -0.2, 0.2, 0.6, -0.16, STEEL).box(-0.2, 0, 0.16, -0.16, 0.6, 0.2, STEEL).box(0.16, 0, 0.16, 0.2, 0.6, 0.2, STEEL).cyl(0, 0, 0.26, 0.55, 0.9, TANK, 8).cone(0, 0, 0.27, 0.9, 1, STEEL, 8); break;
    case 'spire': b.box(-0.3, 0, -0.3, 0.3, 0.55, 0.3, W).box(-0.2, 0.55, -0.2, 0.2, 0.85, 0.2, W).pyramid(-0.12, -0.12, 0.12, 0.12, 0.85, 1.15, GLASS).windows(-0.3, -0.3, 0.3, 0.3, 0.04, 0.5, 5, GLASS); break;
    default: b.box(-0.4, 0, -0.4, 0.4, 0.7, 0.4, W);
  }
  return b.done();
}
export const CB_KINDS = ['apts', 'tower', 'office', 'shop', 'mall', 'civic', 'school', 'hospital', 'park', 'culture', 'stadium', 'hotel', 'market', 'shed', 'factory', 'silo', 'tanks', 'mine', 'plant', 'solar', 'wind', 'tech', 'farm', 'greenhouse', 'obs', 'yard', 'watertower', 'spire'] as const;

// ---- industries / nation kits (designed on a 1x1 footprint, instance scaled uniformly by ~(w+h)/2) ----
function ind(kind: string): MeshData {
  const b = new Mb();
  switch (kind) {
    case 'coalmine': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#6e6a60')); b.box(-0.4, 0, -0.1, -0.05, 0.22, 0.35, W).box(0.0, 0, -0.35, 0.04, 0.6, -0.31, STEEL).box(0.25, 0, -0.35, 0.29, 0.6, -0.31, STEEL).box(0.0, 0.55, -0.35, 0.29, 0.6, -0.31, STEEL).cone(0.25, 0.25, 0.25, 0, 0.3, COAL, 7); break;
    case 'power': b.box(-0.45, 0, -0.35, 0.05, 0.3, 0.35, W).gable(-0.47, -0.37, 0.07, 0.37, 0.3, 0.4, ROOF2); stack(b, -0.3, -0.1, 0.05, 0.9); stack(b, -0.1, -0.1, 0.05, 0.9); b.cyl(0.3, 0.0, 0.17, 0, 0.6, CONC, 10, true, 0.11); break;
    case 'forest': ground(b, C('#4e7a3a'), 0.005); for (const [x, z] of [[-0.3, -0.3], [0.1, -0.35], [0.35, 0.0], [-0.35, 0.1], [0.0, 0.3], [-0.05, -0.05]]) b.cyl(x, z, 0.03, 0, 0.1, C('#5b3d22'), 4, false).cone(x, z, 0.16, 0.08, 0.5, C('#2f6a2f'), 6); b.box(0.15, 0, 0.2, 0.45, 0.2, 0.4, WOOD).gable(0.13, 0.18, 0.47, 0.42, 0.2, 0.32, C('#6b5d52')); break;
    case 'sawmill': b.box(-0.45, 0, -0.3, 0.2, 0.35, 0.3, C('#a8793f')).gable(-0.47, -0.32, 0.22, 0.32, 0.35, 0.55, C('#6b5d52')); logs(b, 0.32, -0.2, 3); logs(b, 0.32, 0.1, 3); stack(b, -0.3, 0.2, 0.04, 0.7, STEEL); break;
    case 'oil': ground(b, C('#5d5a52'), 0.005); for (const [x, z] of [[-0.25, -0.25], [0.25, -0.2], [0.0, 0.25]]) { b.mb.tri(x - 0.1, 0, z, x + 0.1, 0, z, x, 0.6, z, 0.2, 0.2, 0.22, 0, 0, 1); b.mb.tri(x, 0, z - 0.1, x, 0, z + 0.1, x, 0.6, z, 0.2, 0.2, 0.22, 1, 0, 0); b.box(x + 0.1, 0, z - 0.04, x + 0.2, 0.08, z + 0.04, DARK); } break;
    case 'refinery': tankAt(b, -0.3, -0.25, 0.14, 0.35); tankAt(b, -0.3, 0.2, 0.14, 0.35); b.cyl(0.1, -0.2, 0.06, 0, 0.9, STEEL, 6).cyl(0.3, -0.2, 0.05, 0, 0.7, STEEL, 6).cyl(0.1, 0.1, 0.07, 0, 0.55, TANK, 6).box(0.0, 0, 0.25, 0.45, 0.14, 0.4, DARK); stack(b, 0.35, 0.05, 0.03, 0.9, STEEL); break;
    case 'farm': b.plate(-0.5, -0.5, 0.5, 0.5, 0.01, C('#b9a05a')).rows(-0.5, -0.5, 0.5, 0.5, 0.01, 8, C('#9a8240')); b.box(-0.4, 0, -0.35, 0.0, 0.25, 0.0, C('#a8402d')).gable(-0.42, -0.37, 0.02, 0.02, 0.25, 0.42, C('#6b5d52')); tankAt(b, 0.2, -0.2, 0.07, 0.45); b.cone(0.2, -0.2, 0.07, 0.45, 0.55, STEEL, 8); b.box(-0.35, 0, 0.1, -0.1, 0.12, 0.25, W); break;
    case 'factory': b.box(-0.45, 0, -0.35, 0.3, 0.35, 0.35, W).gable(-0.47, -0.37, 0.32, 0.37, 0.35, 0.5, ROOF2).box(0.3, 0, -0.2, 0.46, 0.5, 0.2, mul(W, 0.85)); stack(b, -0.3, 0.0, 0.05, 0.85); b.windows(-0.45, -0.35, 0.3, 0.35, 0.08, 0.3, 1, WIN); break;
    case 'ironmine': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#7a4b3a')); b.box(-0.4, 0, -0.1, -0.05, 0.2, 0.35, W).box(0.0, 0, -0.35, 0.04, 0.55, -0.31, STEEL).box(0.25, 0, -0.35, 0.29, 0.55, -0.31, STEEL).box(0.0, 0.5, -0.35, 0.29, 0.55, -0.31, STEEL).cone(0.25, 0.25, 0.25, 0, 0.3, RUST, 7); break;
    case 'steel': b.box(-0.45, 0, -0.35, 0.3, 0.4, 0.35, W).gable(-0.47, -0.37, 0.32, 0.37, 0.4, 0.55, ROOF2); b.cyl(0.35, -0.2, 0.1, 0, 0.7, STEEL, 8).cyl(0.35, 0.2, 0.1, 0, 0.7, STEEL, 8); stack(b, -0.3, -0.1, 0.05, 1); stack(b, -0.1, -0.1, 0.05, 1); b.box(-0.4, 0, 0.38, 0.3, 0.1, 0.5, C('#b5532a')); break;
    case 'bank': b.box(-0.4, 0, -0.4, 0.4, 0.6, 0.4, W).gable(-0.44, -0.44, 0.44, 0.44, 0.6, 0.75, ROOF2, false); for (let i = 0; i < 4; i++) b.cyl(-0.3 + i * 0.2, 0.46, 0.04, 0, 0.55, W, 6); b.windows(-0.4, -0.4, 0.4, 0.4, 0.1, 0.5, 1, WIN); break;
    case 'quarry': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#9b948a')); b.plate(-0.3, -0.3, 0.2, 0.2, -0.0, C('#6d675f')); b.box(0.25, 0, 0.2, 0.45, 0.15, 0.4, W).cone(-0.4, 0.3, 0.2, 0, 0.3, STONE, 6).cone(0.3, -0.3, 0.15, 0, 0.25, STONE, 5).box(-0.45, 0, -0.45, -0.2, 0.22, -0.3, C('#d6a62a')); break;
    case 'paper': b.box(-0.45, 0, -0.35, 0.3, 0.4, 0.35, W).gable(-0.47, -0.37, 0.32, 0.37, 0.4, 0.55, ROOF2).cyl(0.35, 0.0, 0.1, 0, 0.5, TANK, 8); stack(b, -0.3, -0.1, 0.05, 0.9, STEEL); logs(b, 0.3, 0.38, 3); break;
    case 'printing': b.box(-0.45, 0, -0.4, 0.45, 0.35, 0.4, C('#c8b8e8')).gable(-0.47, -0.42, 0.47, 0.42, 0.35, 0.5, ROOF2).box(0.2, 0.35, -0.3, 0.4, 0.55, -0.1, STEEL).windows(-0.45, -0.4, 0.45, 0.4, 0.08, 0.3, 1, WIN); break;
    case 'bmat': b.box(-0.45, 0, -0.3, 0.1, 0.4, 0.3, W).gable(-0.47, -0.32, 0.12, 0.32, 0.4, 0.55, ROOF2); b.cone(0.3, -0.2, 0.18, 0, 0.3, C('#c2bdb5'), 6).cone(0.3, 0.25, 0.14, 0, 0.22, C('#a8a29e'), 6); tankAt(b, -0.3, 0.4, 0.07, 0.5); break;
    case 'food': b.box(-0.45, 0, -0.35, 0.3, 0.35, 0.35, W).gable(-0.47, -0.37, 0.32, 0.37, 0.35, 0.5, C('#e0a060')); tankAt(b, 0.38, -0.2, 0.08, 0.6); b.cone(0.38, -0.2, 0.08, 0.6, 0.72, STEEL, 8); tankAt(b, 0.38, 0.1, 0.08, 0.6); stack(b, -0.3, 0.0, 0.04, 0.7, STEEL); break;
    case 'water': b.cyl(0, 0, 0.35, 0.0, 0.05, C('#4f7fa8'), 10); b.box(-0.45, 0, 0.2, -0.15, 0.3, 0.45, W); b.cyl(0.2, -0.1, 0.1, 0, 0.5, STEEL, 8); break;
    case 'plantation': b.plate(-0.5, -0.5, 0.5, 0.5, 0.01, C('#5d8c3a')); for (let i = 0; i < 12; i++) { const x = -0.38 + (i % 4) * 0.25, z = -0.3 + Math.floor(i / 4) * 0.28; b.cyl(x, z, 0.02, 0.0, 0.14, WOOD, 4, false).cone(x, z, 0.1, 0.1, 0.3, C('#3f7f2f'), 6); } b.box(0.3, 0, 0.3, 0.48, 0.2, 0.48, W); break;
    case 'toyfac': b.box(-0.45, 0, -0.4, 0.45, 0.4, 0.4, C('#ff9ec4')).gable(-0.47, -0.42, 0.47, 0.42, 0.4, 0.6, C('#6fb8ff')).cyl(0.3, 0.3, 0.09, 0, 0.8, C('#ffd54a'), 8, true, 0.07); b.cyl(-0.25, -0.1, 0.1, 0.4, 0.55, C('#8ee08e'), 8); break;
    case 'candy': for (const [x, z] of [[-0.25, -0.25], [0.25, -0.2], [0.0, 0.25], [-0.3, 0.3]]) { b.cyl(x, z, 0.04, 0, 0.35, C('#e8d0e0'), 5, false).cyl(x, z, 0.2, 0.3, 0.8, C('#ff8fc8'), 8, true, 0.16); } break;
    case 'toyplain': ground(b, C('#f6c0dc'), 0.005); b.cyl(0, 0, 0.3, 0.0, 0.08, C('#7ad0ff'), 10); b.cyl(0, 0, 0.05, 0.08, 0.5, C('#c9f0ff'), 6, false); break;
    case 'cola': ground(b, C('#6b3b2a'), 0.005); for (const [x, z] of [[-0.25, -0.2], [0.25, -0.2], [0.0, 0.25]]) { b.cyl(x, z, 0.06, 0, 0.55, C('#4a2a1e'), 6, true, 0.04); b.cyl(x, z, 0.12, 0.5, 0.58, C('#2b1a14'), 8); } break;
    case 'battery': for (let i = 0; i < 6; i++) b.cyl(-0.35 + (i % 3) * 0.35, -0.25 + (i >> 1 & 1) * 0.5 - (i > 3 ? 0 : 0), 0.12, 0, 0.6, C(i & 1 ? '#ffd54a' : '#ff9a3c'), 8); break;
    case 'sugar': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#f1e8d8')); b.cone(-0.25, 0, 0.25, 0, 0.5, C('#ffffff'), 6).cone(0.25, 0.1, 0.2, 0, 0.35, C('#f6f0e6'), 6).box(0.2, 0, -0.4, 0.45, 0.2, -0.15, C('#ff9ec4')); break;
    default: b.box(-0.4, 0, -0.4, 0.4, 0.5, 0.4, W);
  }
  return b.done();
}
export const IND_KINDS = ['coalmine', 'power', 'forest', 'sawmill', 'oil', 'refinery', 'farm', 'factory', 'ironmine', 'steel', 'bank', 'quarry', 'paper', 'printing', 'bmat', 'food', 'water', 'plantation', 'toyfac', 'candy', 'toyplain', 'cola', 'battery', 'sugar'] as const;

// ---- Nation Mode early kits ----
function na(kind: string): MeshData {
  const b = new Mb();
  switch (kind) {
    case 'huts': ground(b, C('#9a8460'), 0.005); hut(b, -0.2, -0.15, 0.2, 0.6); hut(b, 0.25, 0.15, 0.17, 0.5); hut(b, -0.15, 0.3, 0.12, 0.4); break;
    case 'camp': ground(b, C('#8a7a58'), 0.005); tent(b, -0.2, -0.1, 0.2, C('#b89a62')); tent(b, 0.25, 0.2, 0.16, C('#a88a52')); logs(b, 0.1, -0.35, 3); b.cyl(0, 0.05, 0.05, 0, 0.04, C('#554'), 6); break;
    case 'pit': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#8f7a58')); b.plate(-0.28, -0.28, 0.28, 0.28, 0.0, C('#5e4d36')); b.cone(-0.38, 0.3, 0.15, 0, 0.2, C('#a89a85'), 5).cone(0.35, -0.3, 0.12, 0, 0.16, C('#a89a85'), 5).box(0.25, 0, 0.25, 0.4, 0.04, 0.35, WOOD); break;
    case 'shaft': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#6b6258')); b.mb.tri(-0.15, 0, -0.1, 0.15, 0, -0.1, 0, 0.6, -0.1, 0.45, 0.32, 0.2, 0, 0, 1); b.mb.tri(-0.15, 0, 0.1, 0.15, 0, 0.1, 0, 0.6, 0.1, 0.45, 0.32, 0.2, 0, 0, -1); b.box(-0.02, 0.55, -0.1, 0.02, 0.6, 0.1, LOG).cone(0.3, 0.3, 0.2, 0, 0.25, COAL, 6); break;
    case 'circle': ground(b, C('#7f9a60'), 0.005); for (let i = 0; i < 8; i++) { const a = i * 0.785; b.box(Math.cos(a) * 0.4 - 0.04, 0, Math.sin(a) * 0.4 - 0.04, Math.cos(a) * 0.4 + 0.04, 0.22 + (i & 1) * 0.08, Math.sin(a) * 0.4 + 0.04, STONE); } hut(b, 0, 0, 0.12, 0.35); break;
    case 'farm': ground(b, C('#a89a5a'), 0.005); b.rows(-0.5, -0.5, 0.5, 0.5, 0.005, 7, C('#8a7a3a')); hut(b, -0.3, -0.3, 0.14, 0.45); break;
    case 'granary': b.cyl(0, 0, 0.3, 0.1, 0.5, C('#b89a62'), 8, true, 0.28); b.cone(0, 0, 0.36, 0.5, 0.9, THATCH, 8); for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) b.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.12, z + 0.03, LOG); break;
    case 'forge': b.box(-0.4, 0, -0.3, 0.2, 0.35, 0.3, C('#9a7f5a')).gable(-0.44, -0.34, 0.24, 0.34, 0.35, 0.55, THATCH); b.cyl(0.32, 0.0, 0.1, 0, 0.7, STONE, 6, true, 0.07); break;
    case 'workshop': b.box(-0.45, 0, -0.3, 0.3, 0.35, 0.3, C('#a8793f')).gable(-0.48, -0.34, 0.33, 0.34, 0.35, 0.6, THATCH); logs(b, 0.38, 0.0, 3); break;
    case 'market': ground(b, C('#9a8d78'), 0.005); for (let i = -1; i <= 1; i += 2) { b.box(i * 0.25 - 0.02, 0, -0.1, i * 0.25 + 0.02, 0.28, -0.06, LOG); b.gable(i * 0.25 - 0.17, -0.2, i * 0.25 + 0.17, 0.2, 0.28, 0.4, i < 0 ? C('#c0392b') : C('#d4ac0d'), false); } break;
    case 'well': b.cyl(0, 0, 0.2, 0, 0.18, STONE, 8, false).cyl(0, 0, 0.14, 0.17, 0.18, C('#3a6a8a'), 8).box(-0.25, 0, -0.03, -0.2, 0.55, 0.03, LOG).box(0.2, 0, -0.03, 0.25, 0.55, 0.03, LOG).gable(-0.3, -0.12, 0.3, 0.12, 0.55, 0.7, THATCH); break;
    case 'yard': ground(b, C('#8d8570'), 0.005); logs(b, -0.2, -0.3, 3); logs(b, 0.2, 0.0, 3); b.box(-0.4, 0, 0.2, -0.1, 0.2, 0.4, C('#a8793f')); break;
    case 'school': b.box(-0.45, 0, -0.25, 0.45, 0.3, 0.25, C('#c4a574')).gable(-0.48, -0.28, 0.48, 0.28, 0.3, 0.55, THATCH).box(-0.04, 0.5, -0.04, 0.04, 0.7, 0.04, STONE); break;
    default: b.box(-0.4, 0, -0.4, 0.4, 0.4, 0.4, C('#a8793f'));
  }
  return b.done();
}
export const NA_KINDS = ['huts', 'camp', 'pit', 'shaft', 'circle', 'farm', 'granary', 'forge', 'workshop', 'market', 'well', 'yard', 'school'] as const;

// ---- stations / depots / airports / misc ----
function st(kind: string): MeshData {
  const b = new Mb();
  switch (kind) {
    case 'rail': b.box(-0.5, 0, 0.12, 0.5, 0.06, 0.4, CONC).box(-0.5, 0, -0.4, 0.5, 0.06, -0.12, CONC); for (const x of [-0.42, 0, 0.42]) b.box(x - 0.015, 0.06, 0.2, x + 0.015, 0.36, 0.23, STEEL).box(x - 0.015, 0.06, -0.23, x + 0.015, 0.36, -0.2, STEEL); b.box(-0.5, 0.36, 0.12, 0.5, 0.4, 0.4, ROOF2).box(-0.5, 0.36, -0.4, 0.5, 0.4, -0.12, ROOF2); break;
    case 'raillarge': b.box(-0.5, 0, 0.1, 0.5, 0.06, 0.45, CONC).box(-0.5, 0, -0.45, 0.5, 0.06, -0.1, CONC).box(-0.3, 0.06, 0.3, 0.3, 0.3, 0.45, BRICK).gable(-0.33, 0.28, 0.33, 0.47, 0.3, 0.45, ROOF2); break;
    case 'bus': b.plate(-0.4, -0.2, 0.4, 0.4, 0.015, C('#6e6e70')); b.box(-0.3, 0.02, 0.18, 0.3, 0.3, 0.2, GLASS).box(-0.32, 0.3, 0.1, 0.32, 0.34, 0.3, C('#3b6ea5')).box(-0.3, 0.02, 0.1, -0.28, 0.3, 0.12, STEEL).box(0.28, 0.02, 0.1, 0.3, 0.3, 0.12, STEEL); break;
    case 'truck': b.plate(-0.45, -0.3, 0.45, 0.4, 0.015, C('#6e6e70')); b.box(-0.4, 0.02, 0.1, 0.0, 0.3, 0.4, C('#9a6b3d')).gable(-0.42, 0.08, 0.02, 0.42, 0.3, 0.42, ROOF2).box(0.1, 0.02, 0.2, 0.4, 0.14, 0.38, C('#d0a040')); break;
    case 'tram': b.plate(-0.4, -0.2, 0.4, 0.4, 0.015, C('#6e6e70')); b.box(-0.3, 0.02, 0.2, 0.3, 0.28, 0.23, GLASS).box(-0.32, 0.28, 0.1, 0.32, 0.32, 0.32, C('#2e8b57')); b.box(0.28, 0.02, 0.1, 0.3, 0.28, 0.12, STEEL).box(-0.3, 0.02, 0.1, -0.28, 0.28, 0.12, STEEL); break;
    case 'dock': b.box(-0.5, 0, -0.5, 0.0, 0.1, 0.5, C('#8a7a65')); b.box(0.0, 0.04, -0.12, 0.5, 0.1, 0.12, WOOD); for (const z of [-0.12, 0.12]) for (const x of [0.15, 0.4]) b.cyl(x, z, 0.025, 0, 0.18, LOG, 4); b.box(-0.4, 0.1, -0.35, -0.1, 0.4, -0.05, W).gable(-0.43, -0.38, -0.07, -0.02, 0.4, 0.55, ROOF); break;
    case 'waypoint': b.box(-0.2, 0, -0.1, 0.2, 0.3, 0.1, W).gable(-0.24, -0.14, 0.24, 0.14, 0.3, 0.45, ROOF2).box(0.3, 0, -0.02, 0.33, 0.45, 0.02, STEEL); break;
    case 'buoy': b.cone(0, 0, 0.12, 0.0, 0.14, C('#d03030'), 8).cyl(0, 0, 0.03, 0.14, 0.4, STEEL, 4).cone(0, 0, 0.06, 0.4, 0.5, C('#f2e040'), 5); break;
    case 'metro': b.box(-0.35, 0, -0.3, 0.35, 0.4, 0.3, C('#6f7e8c')).box(-0.3, 0.4, -0.25, 0.3, 0.46, 0.25, DARK).box(-0.2, 0, 0.3, 0.2, 0.28, 0.32, GLASS); break;
    case 'depot_rail': b.box(-0.4, 0, -0.38, 0.4, 0.4, 0.38, BRICK).gable(-0.44, -0.4, 0.44, 0.4, 0.4, 0.62, ROOF2, false).box(0.38, 0, -0.2, 0.41, 0.32, 0.2, DARK); break;
    case 'depot_road': b.box(-0.4, 0, -0.35, 0.4, 0.34, 0.35, C('#a8a8a4')).gable(-0.44, -0.38, 0.44, 0.38, 0.34, 0.5, ROOF2, false).box(0.38, 0, -0.18, 0.41, 0.26, 0.18, DARK); break;
    case 'depot_ship': b.box(-0.4, 0, -0.35, 0.3, 0.34, 0.35, C('#8a8f96')).gable(-0.44, -0.38, 0.34, 0.38, 0.34, 0.5, ROOF2, false).box(0.3, 0, -0.2, 0.5, 0.06, 0.2, C('#7a6a55')); break;
    case 'hq': b.box(-0.42, 0, -0.42, 0.42, 0.7, 0.42, W).box(-0.3, 0.7, -0.3, 0.3, 1, 0.3, mul(W, 0.95)).box(-0.015, 1, -0.015, 0.015, 1.25, 0.015, STEEL).box(0.015, 1.1, -0.015, 0.2, 1.25, 0.015, C('#c0392b')).windows(-0.42, -0.42, 0.42, 0.42, 0.05, 0.65, 3, GLASS).windows(-0.3, -0.3, 0.3, 0.3, 0.72, 0.98, 2, GLASS); break;
    case 'ap_terminal': b.box(-0.5, 0, -0.4, 0.5, 0.35, 0.4, W).box(-0.52, 0.35, -0.42, 0.52, 0.4, 0.42, ROOF2).windows(-0.5, -0.4, 0.5, 0.4, 0.08, 0.3, 1, GLASS).box(-0.3, 0, 0.4, 0.3, 0.12, 0.5, CONC); break;
    case 'ap_tower': b.box(-0.2, 0, -0.2, 0.2, 0.25, 0.2, W).cyl(0, 0, 0.07, 0.25, 0.8, W, 8).cyl(0, 0, 0.16, 0.8, 0.95, GLASS, 8, true, 0.2).cyl(0, 0, 0.2, 0.95, 0.98, ROOF2, 8); break;
    case 'ap_hangar': b.box(-0.45, 0, -0.4, 0.45, 0.4, 0.4, C('#aeb4ba')).gable(-0.47, -0.42, 0.47, 0.42, 0.4, 0.6, ROOF2, false).box(-0.3, 0, 0.4, 0.3, 0.32, 0.42, DARK); break;
    case 'ap_runway': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#2f3034')); for (let i = -2; i <= 2; i++) b.plate(i * 0.2 - 0.07, -0.02, i * 0.2 + 0.07, 0.02, 0.012, [0.9, 0.9, 0.9]); break;
    case 'ap_apron': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#7d7f84')); b.plate(-0.4, -0.01, 0.4, 0.01, 0.01, C('#d8c040')); break;
    case 'ap_helipad': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#7d7f84')); b.cyl(0, 0, 0.35, 0.005, 0.02, C('#4a4c52'), 10); b.box(-0.12, 0.02, -0.18, -0.08, 0.025, 0.18, C('#f2f2f2')).box(0.08, 0.02, -0.18, 0.12, 0.025, 0.18, C('#f2f2f2')).box(-0.1, 0.02, -0.02, 0.1, 0.025, 0.02, C('#f2f2f2')); break;
    case 'ap_vertipad': b.plate(-0.5, -0.5, 0.5, 0.5, 0.005, C('#6f7d8a')); b.cyl(0, 0, 0.35, 0.005, 0.03, C('#2e3a46'), 8); b.cyl(0, 0, 0.3, 0.03, 0.035, C('#6fd0e0'), 8, false); break;
    case 'ob_transmitter': b.mb.tri(-0.12, 0, 0, 0.12, 0, 0, 0, 1, 0, 0.7, 0.7, 0.72, 0, 0, 1); b.mb.tri(0, 0, -0.12, 0, 0, 0.12, 0, 1, 0, 0.7, 0.7, 0.72, 1, 0, 0); b.box(-0.03, 0.4, -0.03, 0.03, 0.42, 0.03, C('#c0392b')); break;
    case 'ob_lighthouse': b.cyl(0, 0, 0.16, 0, 0.7, W, 8, true, 0.1).cyl(0, 0, 0.13, 0.35, 0.45, C('#c0392b'), 8, false, 0.12).cyl(0, 0, 0.12, 0.7, 0.85, GLASS, 8).cone(0, 0, 0.14, 0.85, 1, C('#c0392b'), 8); break;
    case 'ob_owned': b.plate(-0.5, -0.5, 0.5, 0.5, 0.012, C('#8ab070')); for (const [x, z] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) b.box(x - 0.02, 0, z - 0.02, x + 0.02, 0.12, z + 0.02, WOOD); break;
    case 'dep_rock': b.cone(-0.12, 0.05, 0.28, 0, 0.3, [0.55, 0.53, 0.5], 5).cone(0.2, -0.15, 0.2, 0, 0.22, [0.62, 0.6, 0.57], 5).cone(0.15, 0.25, 0.14, 0, 0.16, [0.5, 0.48, 0.46], 5); break;
    case 'dep_mound': b.cone(0, 0, 0.42, 0, 0.12, [0.7, 0.55, 0.45], 8); break;
    case 'dep_pool': b.cyl(0, 0, 0.3, 0, 0.012, [0.06, 0.06, 0.07], 8); b.cyl(0.2, 0.15, 0.14, 0, 0.015, [0.05, 0.05, 0.06], 6); break;
    case 'dep_patch': b.cyl(0, 0, 0.42, 0, 0.012, [0.3, 0.5, 0.2], 8); break;
    case 'field0': b.plate(-0.5, -0.5, 0.5, 0.5, 0.012, C('#8a6a45')).rows(-0.5, -0.5, 0.5, 0.5, 0.012, 7, C('#6e5233')); break;
    case 'field1': b.plate(-0.5, -0.5, 0.5, 0.5, 0.012, C('#7aa04a')).rows(-0.5, -0.5, 0.5, 0.5, 0.012, 7, C('#5a8a35')); break;
    case 'field2': b.plate(-0.5, -0.5, 0.5, 0.5, 0.012, C('#d2b24a')).rows(-0.5, -0.5, 0.5, 0.5, 0.012, 7, C('#b8963a')); break;
    case 'scaf0': b.plate(-0.45, -0.45, 0.45, 0.45, 0.01, C('#6b543b')).plate(-0.3, -0.3, 0.3, 0.3, 0.005, C('#4b3a28')); b.box(0.3, 0, 0.3, 0.45, 0.12, 0.45, C('#d6a62a')); break;
    case 'scaf1': b.box(-0.46, 0, -0.46, 0.46, 0.08, 0.46, C('#a6a39b')); b.box(0.3, 0.08, 0.3, 0.45, 0.2, 0.45, C('#d6a62a')); break;
    case 'scaf2': b.box(-0.46, 0, -0.46, 0.46, 0.06, 0.46, C('#a6a39b')); for (const x of [-0.4, 0, 0.4]) for (const z of [-0.4, 0, 0.4]) b.box(x - 0.025, 0.06, z - 0.025, x + 0.025, 0.95, z + 0.025, C('#c9a15a')); for (const y of [0.4, 0.95]) b.box(-0.42, y, -0.42, 0.42, y + 0.03, -0.38, C('#c9a15a')).box(-0.42, y, 0.38, 0.42, y + 0.03, 0.42, C('#c9a15a')); break;
    default: b.box(-0.3, 0, -0.3, 0.3, 0.3, 0.3, W);
  }
  return b.done();
}
export const MISC_KINDS = ['rail', 'raillarge', 'bus', 'truck', 'tram', 'dock', 'waypoint', 'buoy', 'metro', 'depot_rail', 'depot_road', 'depot_ship', 'hq', 'ap_terminal', 'ap_tower', 'ap_hangar', 'ap_runway', 'ap_apron', 'ap_helipad', 'ap_vertipad', 'ob_transmitter', 'ob_lighthouse', 'ob_owned', 'dep_rock', 'dep_mound', 'dep_pool', 'dep_patch', 'field0', 'field1', 'field2', 'scaf0', 'scaf1', 'scaf2'] as const;

const builders = new Map<string, () => MeshData>();
for (const k of TREE_KINDS) for (const s of SEASONS) builders.set('tree_' + k + '_' + s, () => tree(k, s));
for (const v of ['cottage', 'pitched', 'flat', 'block', 'tower', 'row'] as const) builders.set('house_' + v, () => house(v));
for (const k of CB_KINDS) builders.set('cb_' + k, () => cb(k));
for (const k of IND_KINDS) builders.set('ind_' + k, () => ind(k));
for (const k of NA_KINDS) builders.set('na_' + k, () => na(k));
for (const k of MISC_KINDS) builders.set(k, () => st(k));
export const MODEL_IDS: string[] = [...builders.keys()];
const cache = new Map<string, MeshData>();
export function hasModel(id: string): boolean { return builders.has(id); }
export function getModel(id: string): MeshData {
  let m = cache.get(id);
  if (!m) { const f = builders.get(id); if (!f) throw new Error('unknown gpu model ' + id); m = f(); cache.set(id, m); }
  return m;
}
