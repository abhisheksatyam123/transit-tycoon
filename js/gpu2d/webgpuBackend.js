/**
 * Zero-dependency Native WebGPU 2D Instanced Sprite Backend.
 * Uses WGSL shaders, a dynamic per-frame ring-offset instance buffer (safe for multiple
 * drawBatch calls per render pass), cached bind groups per texture, and alpha blending.
 */
import { WGSL_QUAD_SHADER } from './shaders.js';
import { BYTES_PER_QUAD } from './quadBatch.js';
import { isPixelArtEnabled } from './pixelArt.js';

const UNIFORM_FLOATS = 12;
const UNIFORM_BYTES = UNIFORM_FLOATS * 4;


/**
 * One-shot upload probe: copyExternalImageToTexture can silently upload blank pixels
 * on some Safari/WebGPU stacks. Uploads a known 1x1 canvas both ways (external copy
 * and writeTexture), reads back one texel each, reports healthy values via telemetry.
 * External copies destination textures with TEXTURE_BINDING|COPY_DST|COPY_SRC|RENDER_ATTACHMENT
 * (Dawn requires RENDER_ATTACHMENT for external-image destinations); readback uses a
 * 1x1 copy into a 256-byte buffer (bytesPerRow must be a 256 multiple for encoder copies;
 * GPUQueue.writeTexture needs no such alignment). All probe resources are destroyed.
 * @param {GPUDevice} device
 * @param {string} format preferred canvas format, echoed into the report
 * @returns {Promise<{extOk:boolean, extPx:number[]|null, wtPx:number[]|null, format:string, stage:string, err?:string}>}
 */
export async function probeCanvasUploads(device, format) {
  const report = { extOk: false, extPx: null, wtPx: null, format, stage: 'start' };
  const disposables = [];
  const readTexel = async (tex) => {
    const buf = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    disposables.push(buf);
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: 256, rowsPerImage: 1 }, [1, 1]);
    device.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    try { return [...new Uint8Array(buf.getMappedRange()).slice(0, 4)]; } finally { buf.unmap(); }
  };
  try {
    const probeTex = device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
    disposables.push(probeTex);
    try {
      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 4; probeCanvas.height = 4;
      const pc = probeCanvas.getContext('2d');
      pc.fillStyle = 'rgb(200,100,50)'; pc.fillRect(0, 0, 4, 4);
      device.queue.copyExternalImageToTexture({ source: probeCanvas }, { texture: probeTex, origin: [0, 0] }, [4, 4]);
      report.extOk = true;
    } catch { report.extOk = false; }
    report.extPx = await readTexel(probeTex).catch(() => null);
    report.stage = 'ext-done';
    const tex2 = device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
    disposables.push(tex2);
    device.queue.writeTexture({ texture: tex2, origin: [0, 0] }, new Uint8Array([200, 100, 50, 255]), { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1]);
    report.wtPx = await readTexel(tex2).catch(() => null);
    report.stage = 'done';
  } catch (e) {
    report.stage = 'probe-failed';
    report.err = String(e?.message || e).slice(0, 120);
  } finally {
    for (const r of disposables) { try { r.destroy?.(); } catch { /* already gone */ } }
  }
  return report;
}

/** Typed WebGPU boot failure. kind: insecure-context | no-gpu | adapter-unavailable | device-unavailable | context-unavailable | device-lost | probe-failed */
export class WebGpuUnavailableError extends Error {
  constructor(kind, message, cause) { super(message); this.name='WebGpuUnavailableError'; this.kind=kind; if(cause) this.cause=cause; }
}
/** True when this origin can expose WebGPU (secure context; localhost counts as secure). */
export function webGpuSecureContextOk(){ try { return !!(globalThis.isSecureContext ?? globalThis.window?.isSecureContext); } catch { return false; } }

/**
 * Create a native WebGPU 2D backend attached to `canvas`.
 * Throws WebGpuUnavailableError (kind) if WebGPU is unavailable; the game is WebGPU-only and never falls back.
 * @param {HTMLCanvasElement} canvas
 */
export async function createWebGpu2DBackend(canvas, opts = {}) {
  const gpu = globalThis.navigator?.gpu;
  if (!webGpuSecureContextOk()) throw new WebGpuUnavailableError('insecure-context','WebGPU requires a secure context (HTTPS or localhost); this page is not secure.');
  if (!gpu) throw new WebGpuUnavailableError('no-gpu','WebGPU not available (navigator.gpu missing — use a current Chrome/Edge/Firefox/Safari, or enable dom.webgpu.enabled in Firefox about:config).');
  const tr = (s, d) => globalThis.__ttTrace?.(s, d);
  const diag = globalThis.__ttDiag || '';
  // Apple mobile WebKit (iPad/iPhone, incl. CriOS/FxiOS) silently uploads blank pixels via
  // copyExternalImageToTexture for HTMLCanvasElement sources: force the getImageData/writeTexture path there.
  const appleMobileWebKit = /iP(hone|ad|od)|CriOS|FxiOS|EdgiOS|OPiOS/.test(globalThis.navigator?.userAgent || '');
  tr('gpu: requestAdapter start');
  const adapter = await gpu.requestAdapter();
  tr('gpu: adapter', adapter ? { fallback: adapter.isFallbackAdapter ?? adapter.info?.isFallbackAdapter, vendor: adapter.info?.vendor, arch: adapter.info?.architecture, desc: adapter.info?.description } : null);
  if (!adapter) throw new WebGpuUnavailableError('adapter-unavailable','WebGPU adapter unavailable (navigator.gpu.requestAdapter() returned null).');
  let device;
  try { device = await adapter.requestDevice(); } catch (e) { throw new WebGpuUnavailableError('device-unavailable','WebGPU device request failed: '+(e?.message||e), e); }
  if (!device) throw new WebGpuUnavailableError('device-unavailable','WebGPU device request returned no device.');
  tr('gpu: device ok');
  let deviceLost = false;
  let disposed = false;
  device.addEventListener?.('uncapturederror', (ev) => {
    console.error('[webgpu2d] uncaptured GPU error:', ev?.error?.message || ev);
    try { (globalThis.__ttUploadProbe = globalThis.__ttUploadProbe || {}).uncaptured = String(ev?.error?.message || ev).slice(0,160); } catch {}
  });
  device.lost?.then((info) => {
    const wasDisposed = disposed;
    deviceLost = true;
    disposed = true;
    if (wasDisposed || info?.reason === 'destroyed') return; // own teardown: backend.dispose()/device.destroy(), not a failure
    console.error('[webgpu2d] GPU device lost:', info?.reason, info?.message);
    try { opts?.onDeviceLost?.(info); } catch { /* ignore */ }
  });
  const ctx = canvas.getContext('webgpu');
  if (!ctx) {
    device.destroy?.();
    throw new WebGpuUnavailableError('context-unavailable','Failed to acquire webgpu canvas context.');
  }

  const format = gpu.getPreferredCanvasFormat ? gpu.getPreferredCanvasFormat() : 'bgra8unorm';
  // One-shot WebKit upload probe (see probeCanvasUploads): reports via __ttUploadProbe.
  probeCanvasUploads(device, format).then((uploadProbe) => {
    globalThis.__ttUploadProbe = uploadProbe;
  }).catch((e) => {
    globalThis.__ttUploadProbe = { extOk: false, extPx: null, wtPx: null, format, stage: 'probe-failed', err: String(e?.message || e).slice(0, 120) };
  });

  ctx.configure({ device, format, alphaMode: 'premultiplied' });
  tr('gpu: configured', { format, w: canvas.width, h: canvas.height });
  // Submit an immediate initial clear frame so Firefox WebRender never stalls waiting
  // for a configured WebGPU canvas's first swapchain texture before firing rAF.
  if (diag !== 'noclear') try {
    const initView = ctx.getCurrentTexture().createView();
    const initEnc = device.createCommandEncoder();
    const initPass = initEnc.beginRenderPass({
      colorAttachments: [{
        view: initView,
        clearValue: { r: 0.11, g: 0.16, b: 0.23, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    initPass.end();
    device.queue.submit([initEnc.finish()]);
    tr('gpu: initial clear submitted');
  } catch (e) {
    console.warn('[webgpu2d] initial clear skipped:', e);
  }

  const shaderModule = device.createShaderModule({ code: WGSL_QUAD_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module: shaderModule,
      entryPoint: 'vs_main',
      buffers: [{
        arrayStride: BYTES_PER_QUAD,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x4' },  // rect
          { shaderLocation: 1, offset: 16, format: 'float32x4' }, // uvRect
          { shaderLocation: 2, offset: 32, format: 'float32x4' }, // tint
        ],
      }],
    },
    fragment: {
      module: shaderModule,
      entryPoint: 'fs_main',
      targets: [{
        format,
        blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'triangle-list' },
  });
  tr('gpu: pipeline created');

  const bindGroupLayout = pipeline.getBindGroupLayout(0);
  const pxFilter = isPixelArtEnabled() ? 'nearest' : 'linear';
  const sampler = device.createSampler({
    magFilter: pxFilter,
    minFilter: pxFilter,
    mipmapFilter: 'nearest',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });

  const uniformData = new Float32Array(UNIFORM_FLOATS);
  const uniformBuffer = device.createBuffer({
    size: UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  let instanceBufBytes = 2 * 1024 * 1024; // 43,690 quads initial (avoids mid-pass buffer growth)
  let instanceBuffer = device.createBuffer({
    size: instanceBufBytes,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  let instanceOffset = 0;
  const deferredBuffers = [];

  let encoder = null;
  let pass = null;
  let drawCalls = 0;
  let quadsDrawn = 0;

  const ensureInstanceCapacity = (neededBytes) => {
    if (disposed || deviceLost || neededBytes <= instanceBufBytes) return;
    let next = instanceBufBytes;
    while (next < neededBytes) next *= 2;
    const old = instanceBuffer;
    instanceBuffer = device.createBuffer({
      size: next,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    instanceBufBytes = next;
    // Never destroy a vertex buffer while a render pass may still reference it; defer until after submit().
    deferredBuffers.push(old);
  };

  const makeTexRecord = (w, h) => {
    const tex = device.createTexture({
      size: [Math.max(1, w | 0), Math.max(1, h | 0), 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const view = tex.createView();
    const bindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: view },
      ],
    });
    return { tex, view, bindGroup, w: Math.max(1, w | 0), h: Math.max(1, h | 0) };
  };

  const writeCanvasToTexture = (tex, source, dstX, dstY, w, h) => {
    if (disposed || deviceLost || !tex) return;
    const cw = Math.max(1, w | 0);
    const ch = Math.max(1, h | 0);
    // Prefer zero-readback GPU-to-GPU copyExternalImageToTexture (avoids 10+ MB getImageData stalls on pan).
    if (!appleMobileWebKit && typeof device.queue.copyExternalImageToTexture === 'function') {
      try {
        device.queue.copyExternalImageToTexture(
          { source },
          { texture: tex, origin: [dstX | 0, dstY | 0, 0] },
          [cw, ch],
        );
        return;
      } catch {
        // Fall through to getImageData + writeTexture for mock canvases or unsupported sources.
      }
    }
    const sctx = typeof source?.getContext === 'function' ? source.getContext('2d') : null;
    if (sctx && typeof sctx.getImageData === 'function') {
      const img = sctx.getImageData(0, 0, cw, ch);
      device.queue.writeTexture(
        { texture: tex, origin: [dstX | 0, dstY | 0, 0] },
        img.data,
        { bytesPerRow: cw * 4, rowsPerImage: ch },
        [cw, ch, 1],
      );
    }
  };

  return {
    kind: 'webgpu',
    get stats() {
      return { calls: drawCalls, quads: quadsDrawn };
    },
    get isLost() {
      return disposed || deviceLost;
    },
    resize(w, h) {
      if (disposed || deviceLost) return;
      const cw = Math.max(1, w | 0);
      const ch = Math.max(1, h | 0);
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
    },
    createAtlasTexture(w, h) {
      if (disposed || deviceLost) return null;
      return makeTexRecord(w, h);
    },
    uploadTexture(existing, source, w, h) {
      if (disposed || deviceLost) return null;
      const cw = Math.max(1, w | 0);
      const ch = Math.max(1, h | 0);
      let rec = existing;
      if (!rec || rec.w !== cw || rec.h !== ch) {
        if (rec?.tex) rec.tex.destroy();
        rec = makeTexRecord(cw, ch);
      }
      writeCanvasToTexture(rec.tex, source, 0, 0, cw, ch);
      return rec;
    },
    uploadSubTexture(rec, source, x, y, w, h) {
      if (disposed || deviceLost || !rec?.tex) return;
      writeCanvasToTexture(rec.tex, source, x | 0, y | 0, w, h);
    },
    destroyTexture(rec) {
      if (disposed || deviceLost) return;
      rec?.tex?.destroy?.();
    },
    beginFrame(frame) {
      if (disposed || deviceLost) return false;
      drawCalls = 0;
      quadsDrawn = 0;
      instanceOffset = 0;

      // Acquire swapchain texture BEFORE touching device.queue so we never submit to a lost/unconfigured surface.
      let currentTex;
      try {
        currentTex = ctx.getCurrentTexture();
      } catch {
        if (disposed || deviceLost) return false;
        try {
          ctx.configure({ device, format, alphaMode: 'premultiplied' });
          tr('gpu: configured', { format, w: canvas.width, h: canvas.height });
          currentTex = ctx.getCurrentTexture();
        } catch (err) {
          console.error('[webgpu2d] getCurrentTexture failed:', err);
          return false;
        }
      }
      if (!currentTex || disposed || deviceLost) return false;

      uniformData[0] = frame.camX || 0;
      uniformData[1] = frame.camY || 0;
      uniformData[2] = frame.zoom || 1;
      uniformData[3] = frame.dpr || 1;
      uniformData[4] = frame.viewW || 1;
      uniformData[5] = frame.viewH || 1;
      uniformData[6] = frame.gradeMix || 0;
      uniformData[7] = frame.nightEmissive || 0;
      uniformData[8] = frame.gradeTint ? frame.gradeTint[0] : 1;
      uniformData[9] = frame.gradeTint ? frame.gradeTint[1] : 1;
      uniformData[10] = frame.gradeTint ? frame.gradeTint[2] : 1;
      uniformData[11] = 0;
      device.queue.writeBuffer(uniformBuffer, 0, uniformData);

      const cc = frame.clearColor || [0.11, 0.16, 0.23, 1];
      const texView = currentTex.createView();
      encoder = device.createCommandEncoder();
      pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: texView,
          clearValue: { r: cc[0], g: cc[1], b: cc[2], a: cc[3] ?? 1 },
          loadOp: 'clear',
          storeOp: 'store',
        }],
      });
      pass.setPipeline(pipeline);
      return true;
    },
    /** Native WebGPU access for custom passes (terrainGpu.js). */
    device,
    format,
    /** Run `fn(pass)` inside the active frame pass, then restore the quad pipeline for later drawBatch calls. */
    runInPass(fn) {
      if (disposed || deviceLost || !pass) return false;
      fn(pass);
      pass.setPipeline(pipeline);
      return true;
    },
    drawBatch(rec, float32View, count) {
      if (disposed || deviceLost || !pass || !rec?.bindGroup || !count) return;
      const byteLen = count * BYTES_PER_QUAD;
      if (instanceOffset + byteLen > instanceBufBytes) {
        ensureInstanceCapacity(instanceOffset + byteLen);
        return;
      }
      device.queue.writeBuffer(
        instanceBuffer,
        instanceOffset,
        float32View.buffer,
        float32View.byteOffset,
        byteLen,
      );
      pass.setBindGroup(0, rec.bindGroup);
      pass.setVertexBuffer(0, instanceBuffer, instanceOffset, byteLen);
      pass.draw(6, count, 0, 0);
      instanceOffset += byteLen;
      drawCalls++;
      quadsDrawn += count;
    },
    endFrame() {
      if (!pass || !encoder) return;
      if (disposed || deviceLost) {
        pass = null;
        encoder = null;
        return;
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
      pass = null;
      encoder = null;
      if (deferredBuffers.length) {
        for (const b of deferredBuffers) b?.destroy?.();
        deferredBuffers.length = 0;
      }
    },
    /** Stop all future WebGPU submissions during page unload without racing Firefox PWebGPU teardown. */
    markUnloading() {
      disposed = true;
      pass = null;
      encoder = null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pass = null;
      encoder = null;
      try { ctx.unconfigure?.(); } catch { /* ignore */ }
      if (!deviceLost) {
        uniformBuffer.destroy?.();
        instanceBuffer.destroy?.();
        for (const b of deferredBuffers) b?.destroy?.();
      }
      deferredBuffers.length = 0;
    },
  };
}
