/**
 * Pure time-of-day -> light parameters for the GPU world (same clock/grade as the canvas: sampleTimeOfDayGrade).
 * Sun azimuth sweeps east->west with the hour; elevation = sin over 06..18 (0 at night; the moon takes over at night).
 */
import { sampleTimeOfDayGrade } from '../../renderer/timeOfDayGrade.js';

export interface LightParams {
  hour: number;
  /** unit vector from the scene toward the light (world: x east/tile x, y up, z tile y) */
  dir: [number, number, number];
  /** sun elevation 0..1 (sin of elevation angle; 0 below horizon) */
  elevation: number;
  sunColor: [number, number, number];
  sunIntensity: number;
  skyColor: [number, number, number];
  groundColor: [number, number, number];
  hemiIntensity: number;
  /** canvas colour-grade overlay: rgb 0..255 + alpha */
  gradeRgb: [number, number, number];
  gradeAlpha: number;
  /** 0 day .. 1 deep night; drives emissives (matches the canvas nightEmissiveFactor * grade.emissiveStrength) */
  night: number;
  /** sky gradient (top, bottom) 0..255 */
  skyTop: [number, number, number];
  skyBottom: [number, number, number];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
const c01 = (c: ArrayLike<number>): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
const mixc = (a: number[], b: number[], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Canvas nightEmissiveFactor (colorGradePass.js): 0 between 05:30 and 18:30, ramps to 1. */
export function nightFactor(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5.5 && h <= 18.5) return 0;
  if (h > 4.5 && h < 5.5) return 5.5 - h;
  if (h > 18.5 && h < 19.5) return h - 18.5;
  return 1;
}

/** Sun elevation sine for an hour (0 outside 06..18, smooth). */
export function sunElevation(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return Math.max(0, Math.sin(((h - 6) / 12) * Math.PI));
}

export function lightParams(hour: number): LightParams {
  const g: any = sampleTimeOfDayGrade(hour);
  const h = ((hour % 24) + 24) % 24;
  const el = sunElevation(h);
  const moon = h >= 6 && h <= 18 ? 0 : 1;
  // azimuth: east (-x) at 06 -> south at 12 -> west (+x) at 18; at night the moon sits opposite, low
  const az = ((h - 6) / 12) * Math.PI;
  const e = Math.max(el, moon * 0.35);
  const horiz = Math.sqrt(Math.max(0, 1 - e * e));
  const dir: [number, number, number] = [-Math.cos(az) * horiz * (moon ? -1 : 1), e, -0.45 * horiz - 0.2];
  const l = Math.hypot(...dir) || 1;
  const night = nightFactor(h) * clamp(g.emissiveStrength ?? 1);
  const key = c01(g.keyLightRgb);
  const moonCol: [number, number, number] = [0.55, 0.65, 0.95];
  const sunColor = mixc(key, moonCol, clamp(night * 1.2));
  const sunIntensity = lerp(0.35, 2.6, Math.pow(el, 0.6)) * (1 - 0.7 * night) + 0.25 * night;
  const sky = c01(g.ambientRgb), shadow = c01(g.shadowRgb);
  const skyColor = mixc([0.97, 0.97, 0.95], sky, clamp(g.ambientAlpha * 1.8));
  const groundColor = mixc([0.6, 0.55, 0.42], shadow, clamp(g.ambientAlpha * 1.8));
  const hemiIntensity = lerp(1.5, 1.0, night);
  const gt = Math.round(g.ambientAlpha * 1000) / 1000;
  const top = mixc([0x6f, 0xa8, 0xe6], [0x0b, 0x14, 0x2e], night), bot = mixc([0xb8, 0xd8, 0xf2], [0x16, 0x22, 0x44], night);
  const warm = clamp(1 - Math.abs(el - 0.15) / 0.3) * (1 - night);
  return {
    hour: h, dir: [dir[0] / l, dir[1] / l, dir[2] / l], elevation: el, sunColor, sunIntensity, skyColor, groundColor, hemiIntensity,
    gradeRgb: [g.ambientRgb[0], g.ambientRgb[1], g.ambientRgb[2]], gradeAlpha: gt, night,
    skyTop: mixc(top, [0xe8, 0x9a, 0x6a], warm * 0.5), skyBottom: mixc(bot, [0xf4, 0xc0, 0x8c], warm * 0.6),
  };
}
