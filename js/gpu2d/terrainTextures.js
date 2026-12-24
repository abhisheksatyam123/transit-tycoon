/**
 * Painted ground textures for TerrainGpuPass: assets/sprites/terrain/ (built by tools/sprites/import-world-terrain.py)
 * -> one mipmapped rgba8unorm texture_2d_array. Any failure rejects; the pass then keeps its procedural ground.
 */

/** Array layer order expected by TERRAIN_WGSL (L_* constants). */
export const TERRAIN_LAYERS = Object.freeze(['grass', 'meadow', 'forest', 'rock', 'sand', 'snow', 'dirt']);

const DIR = 'assets/sprites/terrain/';

/** Next mip level of a square RGBA8 image (2x2 box). */
export function halveMip(src, size) {
  const n = size >> 1, out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const a = (y * 2 * size + x * 2) * 4, b = a + 4, c = a + size * 4, d = c + 4, o = (y * n + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) >> 2;
    }
  }
  return out;
}

async function loadPixels(url, size) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  if (bmp.width !== size || bmp.height !== size) throw new Error(`${url}: expected ${size}x${size}, got ${bmp.width}x${bmp.height}`);
  // getImageData + writeTexture (not copyExternalImageToTexture): see the Apple WebKit note in webgpuBackend.js
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  return new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer);
}

/**
 * @param {GPUDevice} device
 * @param {() => boolean} alive false once the owner is disposed (no upload then)
 * @returns {Promise<{texture: GPUTexture, means: number[][]}|null>} means: average rgba (0..1) per layer
 */
export async function loadTerrainTextureArray(device, alive) {
  const base = new URL(DIR, document.baseURI);
  const res = await fetch(new URL('manifest.json', base));
  if (!res.ok) throw new Error(`terrain manifest: HTTP ${res.status}`);
  const man = await res.json();
  const size = man.size | 0;
  if (man.schema !== 'terrain-textures/1' || size < 2 || (size & (size - 1))) throw new Error('terrain manifest: bad schema or size');
  const images = await Promise.all(TERRAIN_LAYERS.map((id) => {
    const entry = man.layers.find((l) => l.id === id);
    if (!entry) throw new Error(`terrain manifest: missing layer ${id}`);
    return loadPixels(new URL(entry.file, base).href, size);
  }));
  if (!alive()) return null;
  const mipLevelCount = Math.log2(size) + 1;
  device.pushErrorScope('validation');
  const texture = device.createTexture({
    size: [size, size, images.length], format: 'rgba8unorm', mipLevelCount,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  images.forEach((pixels, layer) => {
    let data = pixels, n = size;
    for (let mipLevel = 0; mipLevel < mipLevelCount; mipLevel++) {
      device.queue.writeTexture({ texture, mipLevel, origin: [0, 0, layer] }, data, { bytesPerRow: n * 4, rowsPerImage: n }, [n, n, 1]);
      if (n > 1) { data = halveMip(data, n); n >>= 1; }
    }
  });
  const error = await device.popErrorScope();
  if (error) { texture.destroy(); throw new Error(`terrain upload: ${error.message}`); }
  const means = images.map((pixels) => {
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < pixels.length; i++) sum[i & 3] += pixels[i];
    return sum.map((v) => Math.max(1 / 255, v / (size * size * 255)));
  });
  return { texture, means };
}
