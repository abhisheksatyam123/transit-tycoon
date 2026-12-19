// volumes.mjs - rigid prop volumes and skin-region overrides (normalised units: feet y=0, height 1, centred x/z, front=+Z).
// Spec comes from landmarks.knight.json: props:[{name,bone,type:'capsule',a,b,r} | {name,bone,type:'kite',z:[z0,z1],poly:[[x,y],..]}]
// and regions:[{name,type:'box',x:[..],y:[..],z?:[..],weights:{bone:w,...}}]. Props get 100% weight on one bone (zero bleed).
export function segDist(px, py, pz, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? ((px - a[0]) * abx + (py - a[1]) * aby + (pz - a[2]) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = a[0] + abx * t - px, dy = a[1] + aby * t - py, dz = a[2] + abz * t - pz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
export function inPoly(x, y, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  }
  return c;
}
export function inVolume(x, y, z, v) {
  if (v.type === 'capsule') return segDist(x, y, z, v.a, v.b) < v.r;
  if (v.type === 'kite') return z >= v.z[0] && z <= v.z[1] && inPoly(x, y, v.poly);
  if (v.type === 'box') return x >= v.x[0] && x <= v.x[1] && y >= v.y[0] && y <= v.y[1] && (!v.z || (z >= v.z[0] && z <= v.z[1]));
  throw new Error('unknown volume type ' + v.type);
}
// Returns Map vertexIndex -> {kind:'prop'|'region', name, weights:[[bone,w],...]} for all vertices in a volume.
// Props are applied after regions, so they win on overlap.
export function overrideMap(pos, spec) {
  const map = new Map(), n = pos.length / 3;
  for (const reg of spec.regions || []) {
    for (let i = 0; i < n; i++) if (inVolume(pos[3*i], pos[3*i+1], pos[3*i+2], reg)) map.set(i, { kind: 'region', name: reg.name, weights: Object.entries(reg.weights) });
  }
  for (const pr of spec.props || []) {
    for (let i = 0; i < n; i++) if (inVolume(pos[3*i], pos[3*i+1], pos[3*i+2], pr)) map.set(i, { kind: 'prop', name: pr.name, weights: [[pr.bone, 1]] });
  }
  return map;
}
