/**
 * Zero-dependency reader for embedded atlas metadata stored inside a PNG `iTXt` chunk.
 *
 * Keyword: `singularity-atlas` (UTF-8 JSON, zlib-deflated when compressionFlag === 1).
 * Lets each unit's `atlas.png` carry all animation frames + metadata in a single image file.
 */

export const PNG_ATLAS_META_KEYWORD = 'singularity-atlas';

const PNG_SIG_0 = 0x89504e47;
const PNG_SIG_1 = 0x0d0a1a0a;

async function inflateDeflate(bytes) {
  if (typeof DecompressionStream !== 'function') return null;
  const ds = new DecompressionStream('deflate');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Extract and parse an embedded `singularity-atlas` JSON payload from raw PNG bytes.
 * Returns `null` when the chunk is absent or cannot be decoded (caller falls back to `atlas.json`).
 *
 * @param {ArrayBuffer|Uint8Array} buf
 * @param {string} [keyword=PNG_ATLAS_META_KEYWORD]
 * @returns {Promise<any|null>}
 */
export async function readPngAtlasMeta(buf, keyword = PNG_ATLAS_META_KEYWORD) {
  if (!buf) return null;
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length < 33) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, false) !== PNG_SIG_0 || dv.getUint32(4, false) !== PNG_SIG_1) return null;

  const decoder = new TextDecoder('utf-8');
  let off = 8;
  while (off + 12 <= bytes.length) {
    const len = dv.getUint32(off, false);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;
    const t0 = bytes[off + 4], t1 = bytes[off + 5], t2 = bytes[off + 6], t3 = bytes[off + 7];
    // 'iTXt' = 105, 84, 88, 116
    if (t0 === 105 && t1 === 84 && t2 === 88 && t3 === 116) {
      let p = dataStart;
      let nul = -1;
      for (let i = p; i < dataEnd; i++) {
        if (bytes[i] === 0) { nul = i; break; }
      }
      if (nul > p) {
        const key = decoder.decode(bytes.subarray(p, nul));
        if (key === keyword && nul + 3 <= dataEnd) {
          const compFlag = bytes[nul + 1];
          // compMethod = bytes[nul + 2] (0 = deflate)
          p = nul + 3;
          // skip language tag (null-terminated)
          while (p < dataEnd && bytes[p] !== 0) p++;
          p++;
          // skip translated keyword (null-terminated)
          while (p < dataEnd && bytes[p] !== 0) p++;
          p++;
          if (p <= dataEnd) {
            const payload = bytes.subarray(p, dataEnd);
            let raw = null;
            if (compFlag === 0) raw = payload;
            else if (compFlag === 1) raw = await inflateDeflate(payload);
            if (raw) {
              try {
                return JSON.parse(decoder.decode(raw));
              } catch {
                return null;
              }
            }
          }
        }
      }
    }
    // 'IEND' = 73, 69, 78, 68
    if (t0 === 73 && t1 === 69 && t2 === 78 && t3 === 68) break;
    off = dataEnd + 4;
  }
  return null;
}
