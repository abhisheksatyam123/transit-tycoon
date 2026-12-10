/** Minimal structural types of the simulation data the GPU mesh builders read (kept loose: sim is plain JS). */
export interface TileLike {
  terrain: string;
  height: number;
  rail: number;
  road: number;
  building?: { type: string; level?: number; variant?: number; industryId?: number; kind?: string } | null;
  roadSurface?: string;
  roadLanes?: number;
  highway?: number;
  roadHighway?: boolean;
  avenue?: number;
  trees?: number;
  tunnel?: unknown;
  object?: unknown;
  [k: string]: any;
}
export interface MapLike { width: number; height: number; tiles: TileLike[] }
/** Subset of js/renderer/heights.js Heights. */
export interface HeightsLike {
  tileCorners(x: number, y: number): number[];
  surfaceH(fx: number, fy: number, layer?: string | null): number;
  centerH(x: number, y: number): number;
}
/** Tiles per chunk edge (same as js/renderer/groundCache.js CHUNK). */
export const CHUNK = 16;
export interface MeshData { position: Float32Array; normal: Float32Array; color: Float32Array; vertexCount: number; /** per-vertex instance-colour weight (models) */ tw?: Float32Array; /** per-vertex night-emissive weight */ em?: Float32Array; /** per-vertex night-emissive colour (vehicles) */ ec?: Float32Array }
/** Instances of one object kind: column-major 4x4 matrices (16 floats) + linear rgb (3 floats) each. */
export interface InstanceData { matrices: Float32Array; colors: Float32Array; count: number }
