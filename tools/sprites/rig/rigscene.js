// rigscene.js - shared scene code: load GLB, auto-rig, lights, game-iso camera, frame/overlay/weight renders, GLB export.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { autoRig } from './autorig.js';
import { makeClips, CLIP_SPEC, clipSpecFor } from './clips.js';

// Game 2:1 iso elevation. Source dirs: azimuth of the camera measured from the knight's front (+Z).
export const EL = Math.atan(0.5);
export const DIRS = [
  { name: 'S', az: 0 }, { name: 'SW', az: Math.PI / 4 }, { name: 'W', az: Math.PI / 2 },
  { name: 'NW', az: 3 * Math.PI / 4 }, { name: 'N', az: Math.PI },
];
export const FIG = 0.64; // figure (height 1) = 64% of cell height (~82px in 128; 0.703 clipped the SW sword/helmet overhang)
export const FEET_ROW = 0.84; // feet pinned at 84% from top (108/128)

// Orthographic camera framed so the feet land at (C/2, FEET_ROW*C) and height 1 spans FIG*C px.
export function makeCamera(C, az) {
  const k = FIG * C / Math.cos(EL); // px per camera unit
  const cam = new THREE.OrthographicCamera(-C / 2 / k, C / 2 / k, 1, -1, 0.01, 100);
  const target = new THREE.Vector3(0, 0.5, 0);
  const d = 10;
  cam.position.set(Math.sin(az) * Math.cos(EL) * d, target.y + Math.sin(EL) * d, Math.cos(az) * Math.cos(EL) * d);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  const py = new THREE.Vector3(0, 0, 0).applyMatrix4(cam.matrixWorldInverse).y;
  cam.top = py + FEET_ROW * C / k;
  cam.bottom = cam.top - C / k;
  cam.updateProjectionMatrix();
  return cam;
}

// Lighting tuned for readable backs: strong hemisphere + key + back fill + side fills (Lambert, physical units).
export function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6));
  const L = (x, y, z, I) => { const l = new THREE.DirectionalLight(0xffffff, I); l.position.set(x, y, z); scene.add(l); };
  L(1, 2, 2, 2.4); L(-1, 1.2, -2, 2.6); L(2, 0.8, 0, 1.2); L(-2, 0.8, 0, 1.2);
}

export async function loadGlb(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh = null; gltf.scene.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
  return mesh;
}

// Lambert version of the source material (normals are computed, backs stay readable).
export function lambertFrom(mesh) {
  const src = mesh.material;
  return new THREE.MeshLambertMaterial({ map: src.map || null, color: src.map ? 0xffffff : (src.color ? src.color.clone() : 0xcccccc), side: THREE.DoubleSide });
}

// Full setup: geometry clone -> autoRig -> clips/mixer -> scene.
// opts.role: role id or GLB stem (rig/roles.js). Unknown/absent role => legacy clips (unchanged behaviour).
// K.extras: procedural held gear (children of rig.root, keyframed); K.clipSpec: {clip:{frames,duration,loop}} to sample.
export async function setupKnight(url, landmarks, opts = {}) {
  const mesh = await loadGlb(url);
  const geom = mesh.geometry.clone();
  const stats = { verts: geom.attributes.position.count, tris: geom.index ? geom.index.count / 3 : geom.attributes.position.count / 3 };
  const mat = lambertFrom(mesh);
  const rig = autoRig(geom, mat, { landmarks });
  const role = opts.role || (landmarks && landmarks.role) || null;
  const ctx = { joints: rig.joints, role, landmarks, root: rig.root };
  const clips = makeClips(rig.joints.hips, landmarks && landmarks.clipTuning, ctx); // T9b: bodies may tune attack/death extremes; knight has none
  const extras = []; rig.root.traverse(o => { if (o.userData && o.userData.roleExtra) extras.push(o); });
  const clipSpec = clipSpecFor(clips);
  const scene = new THREE.Scene();
  scene.background = null;
  scene.add(rig.root);
  addLights(scene);
  const mixer = new THREE.AnimationMixer(rig.root);
  const actions = {};
  for (const c of clips) actions[c.name] = mixer.clipAction(c);
  return { rig, clips, scene, mixer, actions, stats, role: ctx.roleId || null, extras, clipSpec };
}

// Pose the rig: clipName at normalised time u (0..1 of the clip).
export function pose(K, clipName, u) {
  const dur = K.actions[clipName].getClip().duration;
  const a = K.actions[clipName];
  K.mixer.stopAllAction();
  a.reset(); a.play();
  K.mixer.setTime(Math.min(u, 0.999999) * dur);
  K.rig.root.updateMatrixWorld(true);
}

// Renderer on a given canvas. Supersampled 2x then drawn into a C x C canvas.
export function makeRenderer() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setClearColor(0x000000, 0);
  return r;
}

export function renderPng(K, r, clipName, u, az, C, extra) {
  pose(K, clipName, u);
  const cam = makeCamera(C, az);
  r.setSize(2 * C, 2 * C, false);
  r.setViewport(0, 0, 2 * C, 2 * C);
  r.clear();
  r.render(K.scene, cam);
  const out = document.createElement('canvas'); out.width = C; out.height = C;
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(r.domElement, 0, 0, C, C);
  if (extra) extra(g, cam, C);
  return out;
}

export function frameDataUrl(K, r, clipName, dirIdx, u, C) {
  return renderPng(K, r, clipName, u, DIRS[dirIdx].az, C).toDataURL('image/png');
}

// Skeleton overlay: bones as lines + joints, on top of the front view.
export function overlayCanvas(K, r, clipName, u, C, az) {
  return renderPng(K, r, clipName, u, az === undefined ? 0 : az, C, (g, cam) => {
    const P = (obj) => {
      const v = new THREE.Vector3(); obj.getWorldPosition(v); v.project(cam);
      return [(v.x + 1) / 2 * C, (1 - v.y) / 2 * C];
    };
    g.lineWidth = 2;
    for (const [name, bone] of Object.entries(K.rig.bones)) {
      const p0 = P(bone);
      for (const ch of bone.children) if (ch.isBone) {
        const p1 = P(ch); g.strokeStyle = name[0] === 'L' ? '#ff5050' : name[0] === 'R' ? '#50c8ff' : '#ffff50';
        g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
      }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(p0[0], p0[1], 3, 0, 6.3); g.fill();
    }
  });
}

// Weight debug: colour each vertex by its dominant bone.
export function weightCanvas(K, r, C, az) {
  const m = K.rig.mesh, geom = m.geometry, old = m.material;
  const si = geom.attributes.skinIndex.array, n = geom.attributes.position.count;
  const col = new Float32Array(n * 3), c = new THREE.Color();
  for (let v = 0; v < n; v++) { c.setHSL((si[4 * v] / 17) % 1, 0.85, 0.5); col[3 * v] = c.r; col[3 * v + 1] = c.g; col[3 * v + 2] = c.b; }
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  m.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const canvas = renderPng(K, r, 'idle', 0, az === undefined ? 0 : az, C);
  m.material = old; geom.deleteAttribute('color');
  return canvas;
}

export function exportGlb(K) {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(K.rig.root, (buf) => resolve(buf), (e) => reject(e), { binary: true, animations: K.clips });
  });
}
export function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
