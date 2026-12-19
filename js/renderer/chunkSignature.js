/**
 * Pure ground chunk signature computation shared by the 2D GroundCache and the 3D GPU ChunkManager.
 * Kept free of Canvas / SVG / DOM dependencies so GpuRenderer can hash chunks without pulling in
 * the 2D Canvas renderer or its art modules.
 */

export const CHUNK = 16;

const TERRAIN_CODE = { grass: 1, forest: 2, desert: 3, rock: 4, snow: 5, water: 6 };

/** Cheap deterministic string hash for the few string tile fields in the signature. */
function strHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

/**
 * Signature of a chunk's ground-relevant content (tiles + 2-tile halo, corner heights,
 * discrete winter blend tier, season, and barred level crossings).
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{data:ArrayLike<number>,cw:number}} heights
 * @param {number} cx
 * @param {number} cy
 * @param {number} [winterBlend=0]
 * @param {string} [season='summer']
 * @param {Set<number>|null} [barred=null]
 * @returns {number}
 */
export function groundChunkSignature(map, heights, cx, cy, winterBlend = 0, season = 'summer', barred = null) {
  const m = map;
  let h = 17;
  const W = m.width, H = m.height;
  const cx0 = cx * CHUNK, cy0 = cy * CHUNK;
  const x1 = Math.min(W, (cx + 1) * CHUNK), y1 = Math.min(H, (cy + 1) * CHUNK);
  // chunk tile rect plus a 2-tile halo on every side (clamped): staircase/shore/cliff drawing reads all four
  // neighbours (transport.js isStaircaseCorner reads x+1/y+1), and water tint reads 2-tile land distance
  const hx0 = Math.max(0, cx0 - 2), hy0 = Math.max(0, cy0 - 2);
  const hx1 = Math.min(W - 1, x1 + 1), hy1 = Math.min(H - 1, y1 + 1);
  for (let y = hy0; y <= hy1; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const t = m.tiles[y * W + x];
      const b = t.building;
      const lm = b && b.type === 'landmark' ? 7 + (b.dx | 0) * 3 + (b.dy | 0) * 5 + (b.id ? b.id.length : 0) * 11 : 0;
      const bc = b ? (b.type === 'station' ? (b.kind === 'rail' ? 3 : 4) + (b.axis === 'y' ? 8 : 0) : b.type === 'depot' ? 5 : 1) : 0;
      const bar = barred && barred.has(y * W + x) ? 1 : 0; // level crossing barriers (levelCrossing.js)
      h = (Math.imul(h, 31) + bar * 33554393 + (TERRAIN_CODE[t.terrain] | 0) * 7 + t.height * 131 + t.rail * 1031 + (t.bridgeDeck === undefined ? 0 : 977 + (t.bridgeDeck | 0) * 31) + t.road * 16411 + bc * 262147 + (t.avenue | 0) * 1048583 + lm + (t.tunnel | 0) * 2097143 + (t.gradeSep | 0) * 4194301 + (t.tunnelPortal | 0) * 8388593 + (t.trk | 0) * 16777259 + (t.bridgeDeck !== undefined ? t.bridgeDeck + 1 : 0) * 16777213) | 0;
      // Road surface changes alter the cached/native ribbon pixels even when the road mask is unchanged.
      if (t.roadSurface) h = (Math.imul(h, 31) + strHash(String(t.roadSurface))) | 0;

      // fields the cached chunk draws that the legacy hash omitted (renderer-private signature)
      if (t.tram) h = (Math.imul(h, 31) + 1) | 0;
      if (t.river) h = (Math.imul(h, 31) + 2) | 0;
      if (t.canal) h = (Math.imul(h, 31) + 3) | 0;
      if (t.waterH !== undefined && t.waterH !== null) h = (Math.imul(h, 31) + ((t.waterH | 0) + 1) * 193) | 0;
      if (t.lock) h = (Math.imul(h, 31) + (typeof t.lock === 'number' ? t.lock : 4)) | 0;
      if (t.overBridge) h = (Math.imul(h, 31) + strHash(String(t.overBridge))) | 0;
      if (t.overBits) h = (Math.imul(h, 31) + (t.overBits | 0)) | 0;
      if (t.bridgeRamp) {
        const r = t.bridgeRamp;
        const c = r.corner ? ((r.corner.entry | 0) + 1) * 31 + ((r.corner.exit | 0) + 1) * 97 : 0;
        h = (Math.imul(h, 31) + ((r.dir | 0) * 17 + (r.fromH | 0) * 7 + (r.toH | 0) + c)) | 0;
      }
      if (t.playerTunnel) h = (Math.imul(h, 31) + 5) | 0;
      if (b && b.type === 'station') {
        if (b.kind) h = (Math.imul(h, 31) + strHash(String(b.kind))) | 0;
        if (b.part) h = (Math.imul(h, 31) + strHash(String(b.part))) | 0;
        if (b.metro) h = (Math.imul(h, 31) + strHash(typeof b.metro === 'string' ? b.metro : String(b.metro.color || ''))) | 0;
      }
    }
  }
  // corner heights of the chunk (incl. the shared south/east border) capture neighbour influence;
  // clamp to the vertex grid (the old +1 ran off the grid on the last chunk row -> NaN -> constant 0)
  const hd = heights.data, cw = heights.cw;
  const hxMax = Math.min(W, x1 + 1), hyMax = Math.min(H, y1 + 1);
  for (let yy = cy0; yy <= hyMax; yy++) {
    for (let xx = cx0; xx <= hxMax; xx++) h = (Math.imul(h, 31) + Math.round(hd[yy * cw + xx] * 64)) | 0;
  }
  const wbTier = Math.round((winterBlend ?? 0) * 100);
  h = (Math.imul(h, 31) + wbTier * 65537) | 0;
  const sHash = strHash(String(season || 'summer'));
  h = (Math.imul(h, 31) + sHash * 131071) | 0;
  return h;
}
