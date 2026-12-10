/**
 * Per-tile transport mesh builders (no three.js). Pure: MeshBuilder in, triangles out. Implementation lives in ./transport/*.
 * Everything is draped on the terrain by splitting polygons along the tile's N-S diagonal (exact on both triangles) plus a tiny view-ray lift.
 */
import type { MeshBuilder } from './meshBuilder.js';
import { TileCtx } from './transport/geom.js';
import { buildRoad, roadHW } from './transport/road.js';
import { buildRail, buildCrossing, buildSignal, buildCatenary } from './transport/rail.js';
import { buildBridgeDeck, buildViaduct, buildAqueduct, buildPortal, buildGradeSepSupports, GRADE_SEP_LIFT, deckMask, isRoadDeck, deckHalfWidth } from './transport/bridge.js';
import { addNetTile, type NetTileResult } from './transport/netRibbon.js';
import type { ChunkNet } from './transport/netData.js';
import type { HeightsLike, TileLike } from './types.js';

export function roadHalfWidth(t: TileLike): number { return roadHW(t); }

/** Draw all transport on tile (x,y): roads, rail, signals, catenary, crossings, bridges, tunnel portals, viaducts, aqueducts. */
export function addTransport(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number, net: ChunkNet | null = null, W = 0): void {
  const c = new TileCtx(mb, hs, x, y);
  // smooth net ribbons (multi-tile curves, diagonals, Circle/Curve ellipses) replace the per-tile pieces of covered tiles
  const nr: NetTileResult | null = net ? addNetTile(c, t, y * W + x, net) : null;
  if (nr && nr.axis) c.axis = nr.axis;
  if (t.tunnel && !t.tunnelPortal) return; // underground run: nothing on the surface
  if (t.aqueduct && t.aqueduct.role === 'deck') { buildAqueduct(c, t); return; }
  const deck = t.bridgeDeck !== undefined;
  let road = t.road & 15, rail = t.rail & 15;
  if (deck) {
    const m = deckMask(t) || 5;
    if (t.overBridge) { if (t.overBridge === 'road') road = m; else rail = m; } else if (isRoadDeck(t)) road = m; else rail = m;
    buildBridgeDeck(c, t);
  }
  const grade = t.gradeSep === 1 && road && rail;
  if (rail) {
    if (!(nr && nr.rail)) buildRail(c, t, rail, !!road && !grade);
    if (t.signal) buildSignal(c, t, rail);
    if (t.elec) buildCatenary(c, rail);
    if (t.trk === 2 || t.trk === 3) buildViaduct(c, rail);
  }
  if (road) {
    if (grade) { c.up0 = GRADE_SEP_LIFT; buildGradeSepSupports(c, road, roadHW(t) + 0.03); }
    if (!(nr && nr.road)) buildRoad(c, t, road);
    c.up0 = 0;
    if (rail && !grade && !deck) buildCrossing(c, roadHW(t));
  }
  if (t.tunnelPortal) buildPortal(c, t);
  void deckHalfWidth;
}
export function addRoad(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void { buildRoad(new TileCtx(mb, hs, x, y), t, t.road & 15); }
export function addRail(mb: MeshBuilder, hs: HeightsLike, t: TileLike, x: number, y: number): void { buildRail(new TileCtx(mb, hs, x, y), t, t.rail & 15, false); }
