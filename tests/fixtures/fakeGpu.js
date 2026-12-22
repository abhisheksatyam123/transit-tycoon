/** Canvas and WebGPU-backend stand-ins for renderer tests (no DOM, no GPU). */
export function fakeCanvas() {
  const canvas = { width: 0, height: 0 };
  const ctx = new Proxy({}, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) });
      if (p === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern') return () => ({ addColorStop() {} });
      if (p === 'getTransform') return () => ({ a: 1 });
      return () => {};
    },
  });
  canvas.getContext = () => ctx;
  return canvas;
}

export function fakeBackend() {
  const b = {
    textures: 0, destroyed: 0, uploads: 0,
    createAtlasTexture(w, h) { b.textures++; return { w, h }; },
    uploadSubTexture() { b.uploads++; },
    destroyTexture() { b.destroyed++; },
  };
  return b;
}
