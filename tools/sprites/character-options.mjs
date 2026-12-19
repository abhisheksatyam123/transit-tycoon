// character-options.mjs - one place that turns a characters/<stem>.glb into bakeCharacter options, so the game bake
// (build-assets.mjs) and any on-demand bake (e.g. a higher-detail review at a larger base cell) use the identical
// rig input, role clips, tint rule and gear.
//   const gear = loadGear();                                   // tools/sprites/unit-gear.json by default
//   const o = characterOptions('clubman', { inbox: 'models-inbox', gear });
//   await bakeCharacter({ ...o, out, cell: 192, stylize: scaleStylize(STYLE_A, 192), masks: false, metrics: false });
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEAR_FILE = join(HERE, 'unit-gear.json');
export const ATTACH_FILE = join(HERE, 'weapons-src', 'attach.json');
// game style "A" at the 64 px base cell
export const STYLE_A = Object.freeze({ toon: 3, contrast: 1.1, saturation: 1.15, unsharp: 0.4, outlinePx: 0.8 });
// outline width is in cell px: keep it proportional when baking at another base cell
export const scaleStylize = (st, cell, base = 64) => ({ ...st, outlinePx: +((st.outlinePx || 0) * cell / base).toFixed(3) });

export function loadGear(gearFile = GEAR_FILE) {
  const doc = JSON.parse(readFileSync(gearFile, 'utf8'));
  return { file: resolve(gearFile), units: doc.units || {}, bodies: doc.bodies || {}, weaponAttach: doc.weaponAttach || {} };
}
let ATTACH = null;
const attach = () => (ATTACH ||= JSON.parse(readFileSync(ATTACH_FILE, 'utf8')));

// Modular weapon specs for a unit/stem (weapons/<key>.glb that exist). Bodies with embedded gear list none.
export function weaponSpecs(id, { inbox, gear }) {
  const body = gear.bodies[id];
  const keys = (body && Array.isArray(body.weapons)) ? body.weapons : ((gear.units[id] || {}).weapons || []);
  return keys.filter(w => existsSync(join(inbox, 'weapons', w + '.glb'))).map(w => {
    const at = attach()[gear.weaponAttach[w] || w] || { bone: /shield$/.test(w) ? 'L_hand' : 'R_hand' };
    return { name: w, file: join(inbox, 'weapons', w + '.glb'), bone: at.bone, offset: at.offset || [0, 0, 0], rotationDeg: at.rotationDeg || [0, 0, 0], scale: at.scale || 1 };
  });
}

// Era of a character stem: unit-gear bodies.<stem>.era, else villager_<era>_<sex>, else an '<era>_' prefix (known eras only).
export function eraOf(stem, gear, eraIds) {
  const b = gear.bodies[stem];
  if (b && b.era !== undefined) return b.era;
  const m = stem.match(/^villager_(.+)_(male|female)$/);
  if (m && eraIds.includes(m[1])) return m[1];
  return eraIds.find(e => stem.startsWith(e + '_')) || null;
}

const weapons0 = (stem, inbox, gear) => (gear.bodies[stem] && gear.bodies[stem].embedded === true) ? [] : weaponSpecs(stem, { inbox, gear });
// bakeCharacter options for characters/<stem>.glb (landmarks sidecar only when present; nothing is written to the inbox)
export function characterOptions(stem, { inbox, gear }) {
  const dir = join(inbox, 'characters');
  const glb = join(dir, stem + '.glb');
  if (!existsSync(glb)) throw new Error('no characters/' + stem + '.glb in ' + inbox);
  const lm = join(dir, stem + '.landmarks.json');
  const b = gear.bodies[stem] || {};
  const weapons = weapons0(stem, inbox, gear);
  const lmProps = existsSync(lm) ? (JSON.parse(readFileSync(lm, 'utf8')).props || []).length : 0;
  return {
    glb, landmarks: existsSync(lm) ? lm : null,
    role: b.role || stem,
    tintRule: b.tint === undefined ? null : b.tint,  // 'none' keeps source colours; null = legacy automatic rule
    weapons,
    // body is empty-handed when modular weapons are attached, or (legacy) when landmark prop volumes are split out into
    // weapon sprites; bodies.<stem>.embedded = true keeps all source gear in the body atlas (no overlays)
    noProps: weapons.length > 0 || (b.embedded !== true && lmProps > 0),
    embedded: b.embedded === true,
    masks: b.tint !== 'none',                        // tint 'none': no mask pass, no mask.png (index hasMask:false)
  };
}
