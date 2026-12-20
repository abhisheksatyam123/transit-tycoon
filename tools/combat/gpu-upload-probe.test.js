import { expect, test, afterAll } from 'bun:test';
import { probeCanvasUploads } from '../../js/gpu2d/webgpuBackend.js';

const prev = {};
function installMockGlobals() {
  for (const k of ['navigator','document','GPUTextureUsage','GPUBufferUsage','GPUMapMode']) prev[k]=globalThis[k];
  globalThis.GPUTextureUsage = globalThis.GPUTextureUsage || { TEXTURE_BINDING:1, COPY_DST:2, COPY_SRC:4, RENDER_ATTACHMENT:8 };
  globalThis.GPUBufferUsage = globalThis.GPUBufferUsage || { COPY_DST:2, MAP_READ:1 };
  globalThis.GPUMapMode = globalThis.GPUMapMode || { READ:1 };
  Object.defineProperty(globalThis,'navigator',{value:{userAgent:'Chrome'},configurable:true,writable:true});
  Object.defineProperty(globalThis,'document',{value:{createElement:()=>({width:0,height:0,getContext:()=>({fillStyle:'',fillRect(){}})})},configurable:true,writable:true});
}
afterAll(()=>{ for(const k of ['navigator','document','GPUTextureUsage','GPUBufferUsage','GPUMapMode']) globalThis[k]=prev[k]; });

function mockDevice(opts={}) {
  const calls={createTexture:[],createBuffer:[],submit:0,ext:0,wt:0,copyToBuffer:[]};
  const destroyed=[];
  const mockTex=()=>({destroy(){destroyed.push('tex')}});
  const mockBuf=()=>({destroy(){destroyed.push('buf')}, async mapAsync(){ if(opts.mapFail) throw new Error('map failed'); }, getMappedRange:()=>new Uint8Array([200,100,50,255]).buffer, unmap(){}});
  const enc={copyTextureToBuffer(from,to,size){calls.copyToBuffer.push({from,to,size})}, finish:()=>({})};
  return {calls,destroyed,device:{
    createTexture(desc){calls.createTexture.push(desc); return mockTex();},
    createBuffer(desc){calls.createBuffer.push(desc); return mockBuf();},
    createCommandEncoder:()=>enc,
    queue:{ submit(){calls.submit++}, copyExternalImageToTexture(){calls.ext++; if(opts.extThrow) throw new Error('ext unsupported');}, writeTexture(){calls.wt++;} },
  }};
}

test('probe uses RENDER_ATTACHMENT|COPY_DST destinations and 1x1/256-byte readback, cleans up', async () => {
  installMockGlobals();
  const {device,calls,destroyed}=mockDevice();
  const r=await probeCanvasUploads(device,'rgba8unorm');
  expect(r.extOk).toBe(true); expect(r.extPx).toEqual([200,100,50,255]); expect(r.wtPx).toEqual([200,100,50,255]); expect(r.stage).toBe('done');
  for(const d of calls.createTexture) {
    expect(d.usage & globalThis.GPUTextureUsage.RENDER_ATTACHMENT).toBeTruthy();
    expect(d.usage & globalThis.GPUTextureUsage.COPY_DST).toBeTruthy();
    expect(d.usage & globalThis.GPUTextureUsage.COPY_SRC).toBeTruthy();
  }
  for(const c of calls.copyToBuffer) { expect(c.to.bytesPerRow).toBe(256); expect(c.to.rowsPerImage).toBe(1); expect(c.size).toEqual([1,1]); }
  expect(destroyed.length).toBeGreaterThanOrEqual(4); // 2 textures + 2 buffers
});

test('probe reports failure and still cleans up when readback fails', async () => {
  installMockGlobals();
  const {device,destroyed}=mockDevice({mapFail:true});
  const r=await probeCanvasUploads(device,'rgba8unorm');
  expect(r.extPx).toBeNull(); expect(r.wtPx).toBeNull();
  expect(destroyed.length).toBeGreaterThanOrEqual(2);
});

test('probe reports extOk=false when external copy throws', async () => {
  installMockGlobals();
  const {device}=mockDevice({extThrow:true});
  const r=await probeCanvasUploads(device,'bgra8unorm');
  expect(r.extOk).toBe(false); expect(r.format).toBe('bgra8unorm');
});
