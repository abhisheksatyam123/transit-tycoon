// page.js - A3-static browser side. Loads one GLB, renders ortho frames with the characters' lighting/camera convention.
// Camera: elevation atan(0.5) (2:1 iso), camera direction d=(sin az cos EL, sin EL, cos az cos EL), target = ground centre G.
// Model rotation: the model is rotated about its ground point G by rot (radians, around +Y); the camera is fixed per view.
// G = ground centre of the bbox (pivot 'bbox'), or the trunk base (pivot 'trunk', trees): x/z of the lowest narrow
// trunk slice, y = bbox min. A trunk pivot keeps the root fixed when the canopy, roots or a detached log are off-centre.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const EL = Math.atan(0.5);
let R = null, S = null;

function makeRenderer() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setClearColor(0x000000, 0); return r;
}
// same light rig as rig/rigscene.js addLights
function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6));
  const L = (x, y, z, I) => { const l = new THREE.DirectionalLight(0xffffff, I); l.position.set(x, y, z); scene.add(l); };
  L(1, 2, 2, 2.4); L(-1, 1.2, -2, 2.6); L(2, 0.8, 0, 1.2); L(-2, 0.8, 0, 1.2);
}

// ---- trunk base (pivot 'trunk') ----
// Slices the mesh (world-space vertices) into 2%-of-height bins over the lower 40%. The trunk is the narrowest slice
// (p10..p90 spread over x and z); the run of similarly narrow slices below it is followed down towards the ground, so
// wide root flares, ground discs or a fallen log at y=0 do not move the anchor. Returns x/z of the lowest trunk slices.
const TRUNK = { bin: 0.02, from: 0.02, to: 0.40, minVerts: 8, grow: 1.6, slack: 0.02 };
function worldVerts(model) {
  const out = [], v = new THREE.Vector3();
  model.traverse(o => {
    if (!o.isMesh || !o.visible) return;
    const pa = o.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); out.push(v.x, v.y, v.z); }
  });
  return out;
}
function quantile(sorted, q) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]; }
function trunkBase(model, box) {
  const P = worldVerts(model), y0 = box.min.y, H = box.max.y - box.min.y;
  const nb = Math.ceil(TRUNK.to / TRUNK.bin), bins = [];
  for (let b = 0; b < nb; b++) bins.push({ b, xs: [], zs: [] });
  for (let i = 0; i < P.length; i += 3) {
    const b = Math.floor((P[i + 1] - y0) / H / TRUNK.bin);
    if (b >= 0 && b < nb) { bins[b].xs.push(P[i]); bins[b].zs.push(P[i + 2]); }
  }
  for (const s of bins) {
    if (s.xs.length < TRUNK.minVerts) { s.spread = Infinity; continue; }
    const xs = s.xs.sort((a, c) => a - c), zs = s.zs.sort((a, c) => a - c);
    const x10 = quantile(xs, 0.1), x90 = quantile(xs, 0.9), z10 = quantile(zs, 0.1), z90 = quantile(zs, 0.9);
    s.spread = Math.max(x90 - x10, z90 - z10) / H; s.cx = (x10 + x90) / 2; s.cz = (z10 + z90) / 2;
  }
  const first = Math.round(TRUNK.from / TRUNK.bin);
  let best = null;
  for (const s of bins.slice(first)) if (s.spread < Infinity && (!best || s.spread < best.spread)) best = s;
  if (!best) return null;
  const lim = best.spread * TRUNK.grow + TRUNK.slack;
  let lo = best.b;
  while (lo - 1 >= first && bins[lo - 1].spread <= lim) lo--;
  const use = bins.slice(lo, Math.min(lo + 2, best.b + 1));
  const x = use.reduce((a, s) => a + s.cx, 0) / use.length, z = use.reduce((a, s) => a + s.cz, 0) / use.length;
  return { x, z, slice: [+(lo * TRUNK.bin).toFixed(2), +((best.b + 1) * TRUNK.bin).toFixed(2)], spread: +best.spread.toFixed(3) };
}

window.api = {
  // load GLB; returns the unrotated bbox (GLB units, Y up, front = +Z by convention)
  // opts.pivot: 'bbox' (default) | 'trunk'
  async load(url, spinPart = null, opts = {}) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;
    model.traverse(o => {
      if (!o.isMesh) return;
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const src = o.material; const map = Array.isArray(src) ? src[0].map : src.map;
      o.material = new THREE.MeshLambertMaterial({ map: map || null, color: map ? 0xffffff : (src.color ? src.color.clone() : 0xcccccc), side: THREE.DoubleSide });
    });
    model.updateMatrixWorld(true);
    let part = null;
    if (spinPart) {
      const pg = await new GLTFLoader().loadAsync(spinPart.path); part = new THREE.Group(); part.userData.content = pg.scene; pg.scene.traverse(o => { if (o.isMesh && !o.geometry.attributes.normal) o.geometry.computeVertexNormals(); }); part.add(pg.scene);
      part.position.fromArray(spinPart.offset || [0, 0, 0]); model.add(part);
      model.updateMatrixWorld(true);
    }
    let box = new THREE.Box3().setFromObject(model);
    if (part && spinPart.kind) { const pp = new THREE.Box3().setFromObject(part.userData.content); for (let a=0; a<4; a++) { const q = new THREE.Box3(); for (const x of [pp.min.x,pp.max.x]) for (const y of [pp.min.y,pp.max.y]) for (const z of [pp.min.z,pp.max.z]) { const v = new THREE.Vector3(x,y,z); if (spinPart.kind === 'wheel') v.applyAxisAngle(new THREE.Vector3(1,0,0),a*Math.PI/2); else v.applyAxisAngle(new THREE.Vector3(0,1,0),a*Math.PI/2); q.expandByPoint(v); } box.union(q); } }
    const G = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    let root = null;
    if (opts.pivot === 'trunk') {
      root = trunkBase(model, box);
      if (!root) throw new Error('trunk pivot: no trunk slice found');
      G.set(root.x, box.min.y, root.z);
    }
    const scene = new THREE.Scene();
    const holder = new THREE.Group();   // rotation about G
    const inner = new THREE.Group(); inner.add(model); inner.position.copy(G).negate();
    holder.add(inner); scene.add(holder);
    addLights(scene);
    R = R || makeRenderer();
    S = { scene, holder, G, box, part, spinPart };
    return { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new THREE.Vector3()).toArray(), G: G.toArray(), root };
  },
  // one frame: az = view azimuth (rad), rot = model yaw (rad), k = px per GLB unit (1x), C = 1x cell size.
  // Rendered at 2C then downsampled to C (smooth). Returns PNG dataURL (straight alpha).
  render(az, rot, k, C, partAngle = 0) {
    S.holder.rotation.y = rot;
    if (S.part) { const c = S.part.userData.content; c.rotation.set(0, 0, 0); c.rotation[S.spinPart.kind === 'wheel' ? 'x' : 'y'] = partAngle; }
    const cam = new THREE.OrthographicCamera(-C / 2 / k, C / 2 / k, C / 2 / k, -C / 2 / k, 0.01, 2000);
    const t = new THREE.Vector3(0, 0, 0), d = 200; // model is shifted by -G, so its ground centre G sits at the world origin
    cam.position.set(t.x + Math.sin(az) * Math.cos(EL) * d, t.y + Math.sin(EL) * d, t.z + Math.cos(az) * Math.cos(EL) * d);
    cam.lookAt(t); cam.updateMatrixWorld(true);
    R.setSize(2 * C, 2 * C, false); R.setViewport(0, 0, 2 * C, 2 * C); R.clear(); R.render(S.scene, cam);
    const out = document.createElement('canvas'); out.width = C; out.height = C;
    const g = out.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(R.domElement, 0, 0, 2 * C, 2 * C, 0, 0, C, C);
    return out.toDataURL('image/png');
  },
};
window.apiReady = true;
